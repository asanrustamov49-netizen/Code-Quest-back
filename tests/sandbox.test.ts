import { describe, expect, it } from "vitest";
import { arenaExercises } from "../seeds/arena";
import { javascriptCourse } from "../seeds/course-js";
import { projects } from "../seeds/projects";
import { createSandbox, SandboxBusyError, type TestCase } from "../src/plugins/sandbox";

/**
 * B6: песочница. Каждый запуск — отдельный процесс; тесты медленнее обычных (fork на Windows),
 * поэтому лимиты времени проверяются с запасом.
 */
const sandbox = createSandbox();

const SUM_TESTS: TestCase[] = [
  { name: "sum(1, 2)", call: "sum(1, 2)", expected: 3 },
  { name: "скрытый", call: "sum(-1, 1)", expected: 0, hidden: true },
];

describe("результаты", () => {
  it("верное решение → passed, actual совпадает с expected", async () => {
    const result = await sandbox.runTests("function sum(a, b) { return a + b }", SUM_TESTS);

    expect(result.status).toBe("passed");
    expect(result.tests).toEqual([
      { name: "sum(1, 2)", hidden: false, passed: true, expected: 3, actual: 3 },
      { name: "скрытый", hidden: true, passed: true, expected: 0, actual: 0 },
    ]);
  });

  it("неверное решение → failed с expected / actual", async () => {
    const result = await sandbox.runTests("function sum(a, b) { return a - b }", SUM_TESTS);

    expect(result.status).toBe("failed");
    expect(result.tests[0]).toMatchObject({ passed: false, expected: 3, actual: -1 });
    expect(result.tests[1]).toMatchObject({ passed: false, expected: 0, actual: -2 });
  });

  it("переменные верхнего уровня видны тестам; объекты и массивы сравниваются как JSON", async () => {
    const result = await sandbox.runTests('const message = "hi"; const list = [1, { a: 2 }];', [
      { name: "строка", call: "message", expected: "hi" },
      { name: "массив", call: "list", expected: [1, { a: 2 }] },
      { name: "typeof", call: "typeof message", expected: "string" },
    ]);

    expect(result.status).toBe("passed");
  });

  it("ошибка в вызове теста → failed с текстом ошибки, остальные тесты выполняются", async () => {
    const result = await sandbox.runTests("const x = 1;", [
      { name: "нет функции", call: "sum(1, 2)", expected: 3 },
      { name: "x", call: "x", expected: 1 },
    ]);

    expect(result.status).toBe("failed");
    expect(result.tests[0]).toMatchObject({ passed: false, error: "ReferenceError: sum is not defined" });
    expect(result.tests[0]).not.toHaveProperty("actual");
    expect(result.tests[1]).toMatchObject({ passed: true, actual: 1 });
  });

  it("синтаксическая ошибка → error с понятным сообщением, без stack", async () => {
    const result = await sandbox.runTests("function sum(a, b) { return a + b", SUM_TESTS);

    expect(result.status).toBe("error");
    expect(result.error).toMatch(/^SyntaxError: /);
    expect(result.error).not.toMatch(/\bat |\\|\//);
    expect(result.tests.every((t) => !t.passed)).toBe(true);
  });

  it("исключение в коде → error", async () => {
    const result = await sandbox.runTests('throw new TypeError("плохо")', SUM_TESTS);
    expect(result).toMatchObject({ status: "error", error: "TypeError: плохо" });
  });

  it("console.log перехватывается, вывод ограничен 10 000 символов", async () => {
    const small = await sandbox.runTests('console.log("a", 1, { b: 2 }); console.log([1, 2]);', []);
    expect(small.output).toBe('a 1 {"b":2}\n[1,2]');

    const big = await sandbox.runTests('for (let i = 0; i < 100000; i++) console.log("строка вывода");', []);
    expect(big.output.length).toBeLessThanOrEqual(10_000);
  });

  it("starterCode без решения не проходит; undefined-результат не равен ожидаемому", async () => {
    const result = await sandbox.runTests("function sum(a, b) {}", SUM_TESTS);
    expect(result.status).toBe("failed");
    expect(result.tests[0]).not.toHaveProperty("actual");
  });
});

describe("ограничения", () => {
  it("while(true) → timeout не дольше ~3 с", async () => {
    const start = Date.now();
    const result = await sandbox.runTests("while (true) {}", SUM_TESTS);

    expect(result.status).toBe("timeout");
    expect(Date.now() - start).toBeLessThan(4_000);
  });

  it("бесконечный цикл в вызове теста → timeout", async () => {
    const result = await sandbox.runTests("function sum() { for (;;) {} }", SUM_TESTS);
    expect(result.status).toBe("timeout");
  });

  it("бесконечная цепочка промисов → прерывается (timeout или нехватка памяти)", async () => {
    const result = await sandbox.runTests("const loop = () => Promise.resolve().then(loop); loop();", SUM_TESTS);
    expect(["timeout", "error"]).toContain(result.status);
  });

  it("взрыв памяти → error, а не падение API", async () => {
    const result = await sandbox.runTests("const a = []; while (true) a.push(new Array(1e6).fill(1));", SUM_TESTS);
    expect(["error", "timeout"]).toContain(result.status);
  });

  it.each([
    ["process.env", "const v = process.env;"],
    ["require('fs')", 'const fs = require("fs");'],
    ["import('node:fs')", 'import("node:fs").then((fs) => { globalThis.leak = fs; });'],
    ["конструктор Function → process", 'const p = this.constructor.constructor("return process")();'],
    ["eval", 'eval("1 + 1");'],
    ["setTimeout", "setTimeout(() => {}, 10);"],
  ])("нет доступа: %s", async (_case, code) => {
    const result = await sandbox.runTests(code, [{ name: "leak", call: "typeof globalThis.leak", expected: "object" }]);
    // Синхронный доступ бросает (error); import() отклоняется асинхронно — тогда leak не появляется (failed).
    expect(result.status).not.toBe("passed");
    expect(["error", "failed"]).toContain(result.status);
  });

  it.each([
    ["this.constructor.constructor", 'globalThis.leak = this.constructor.constructor("return process")();'],
    ["({}).constructor.constructor", 'globalThis.leak = ({}).constructor.constructor("return process")();'],
    ["console.log.constructor", 'globalThis.leak = console.log.constructor("return process")();'],
  ])("побег из контекста через %s не даёт process", async (_case, code) => {
    const result = await sandbox.runTests(code, [{ name: "leak", call: "typeof globalThis.leak", expected: "object" }]);
    expect(result.status).toBe("error");
    expect(result.error).toMatch(/^EvalError/);
  });

  it("globalThis контекста — не объект процесса", async () => {
    const result = await sandbox.runTests("", [
      { name: "process", call: "typeof process", expected: "undefined" },
      { name: "require", call: "typeof require", expected: "undefined" },
      { name: "конструктор глобального объекта", call: "this.constructor === Object", expected: true },
    ]);
    expect(result.status, JSON.stringify(result.tests)).toBe("passed");
  });

  it("код не может подменить console и сериализатор результатов", async () => {
    const result = await sandbox.runTests('console = 1; globalThis.__cqSerialize = () => "\\"3\\""; function sum(a, b) { return a - b }', [
      { name: "sum", call: "sum(1, 2)", expected: 3 },
    ]);
    expect(result.status).toBe("failed");
  });

  it("очередь переполнена → SandboxBusyError", async () => {
    const tiny = createSandbox({ concurrency: 1, maxQueue: 0 });
    const first = tiny.runTests("while (true) {}", SUM_TESTS);
    await expect(tiny.runTests("1", [])).rejects.toBeInstanceOf(SandboxBusyError);
    await first;
  });
});

describe("задания seed-курса с кодом, задачи Arena и проекты", () => {
  const exercises = [
    ...javascriptCourse.modules
      .flatMap((m) => m.lessons.flatMap((l) => l.exercises))
      .flatMap((e) => (e.type === "code" || e.type === "fix_bug" ? [e] : [])),
    ...arenaExercises,
  ].map((e) => ({ slug: e.slug, solution: e.answer.solution, starterCode: e.starterCode, tests: e.tests }));
  const all = [...exercises, ...projects.map((p) => ({ slug: p.slug, solution: p.solution, starterCode: p.starterCode, tests: p.tests }))];

  it.each(all.map((e) => [e.slug, e] as const))("%s: эталон проходит, стартовый код — нет", async (_slug, exercise) => {
    const solved = await sandbox.runTests(exercise.solution, exercise.tests);
    expect(solved.status, JSON.stringify(solved.tests)).toBe("passed");

    const starter = await sandbox.runTests(exercise.starterCode, exercise.tests);
    expect(starter.status).not.toBe("passed");
  });
});

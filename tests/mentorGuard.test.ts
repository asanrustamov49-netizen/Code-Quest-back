import { describe, expect, it } from "vitest";
import { javascriptCourse } from "../seeds/course-js";
import { exerciseHints } from "../seeds/hints";
import type { ExerciseSeed } from "../seeds/types";
import { revealsSolution } from "../src/services/mentor.guard";

/** Проверка ответа AI: не выдал ли он готовое решение задания (эталон модель не видит). */

describe("revealsSolution", () => {
  it("однострочное решение в ответе — утечка, даже с другими пробелами и кавычками", () => {
    const answer = { solution: 'const message = "Hello, CodeQuest!";' };
    const reply = "Пример:\n```js\nconst message = 'Hello, CodeQuest!'\n```";

    expect(revealsSolution("code", answer, null, reply)).toBe(true);
  });

  it("многострочное решение: большая часть строк эталона в ответе — утечка; комментарии эталона не мешают", () => {
    const answer = { solution: "function sum(a, b) {\n  // складываем\n  const total = a + b;\n  return total;\n}" };
    const reply = "Смотри:\nfunction sum(a,b){\nconst total=a+b;\nreturn total;\n}";

    expect(revealsSolution("code", answer, null, reply)).toBe(true);
  });

  it("подсказка словами или с другим кодом — не утечка", () => {
    const answer = { solution: "function sum(a, b) {\n  const total = a + b;\n  return total;\n}" };

    expect(revealsSolution("code", answer, null, "Тебе нужно вернуть сумму через return, а не печатать её.")).toBe(false);
    expect(revealsSolution("code", answer, null, "Например, return x * 2; возвращает удвоенное число.")).toBe(false);
  });

  it("fix_bug: цитата исходного кода с ошибкой — не утечка; исправленная строка — утечка", () => {
    const starter = "function findMax(numbers) {\n  let max = 0;\n  for (const n of numbers) {\n    if (n > max) max = n;\n  }\n  return max;\n}";
    const answer = { solution: starter.replace("let max = 0;", "let max = numbers[0];") };

    expect(revealsSolution("fix_bug", answer, starter, `Посмотри на свой код:\n${starter}\nС какого значения начинается max?`)).toBe(false);
    expect(revealsSolution("fix_bug", answer, starter, "Замени начало на let max = numbers[0];")).toBe(true);
  });

  it("predict_output: полный вывод в ответе — утечка; короткий вывод не проверяется (совпадёт случайно)", () => {
    expect(revealsSolution("predict_output", { output: "Привет\nМир\n10" }, null, "Программа выведет:\nПривет\nМир\n10")).toBe(true);
    expect(revealsSolution("predict_output", { output: "5" }, null, "Здесь 5 строк кода")).toBe(false);
  });

  it("задания без кода в ответе (choice, fill_blank) и кривой answer — не проверяются", () => {
    expect(revealsSolution("choice", { index: 1 }, null, "Ответ — второй вариант")).toBe(false);
    expect(revealsSolution("code", null, null, "что угодно")).toBe(false);
    expect(revealsSolution("code", { solution: 42 }, null, "что угодно")).toBe(false);
  });
});

describe("revealsSolution на заданиях seed-курса", () => {
  const exercises = javascriptCourse.modules.flatMap((m) => m.lessons).flatMap((l) => l.exercises);
  const withCode = exercises.filter(
    (e): e is Extract<ExerciseSeed, { type: "code" | "fix_bug" }> => e.type === "code" || e.type === "fix_bug",
  );

  it.each(withCode.map((e) => [e.slug, e] as const))("%s: эталон ловится, цитата стартового кода и подсказки seed — нет", (_slug, e) => {
    const solution = (e.answer as { solution: string }).solution;
    expect(revealsSolution(e.type, e.answer, e.starterCode, "Вот так:\n" + solution)).toBe(true);
    expect(revealsSolution(e.type, e.answer, e.starterCode, "Твой код:\n" + e.starterCode)).toBe(false);
    for (const hint of exerciseHints[e.slug] ?? []) {
      expect(revealsSolution(e.type, e.answer, e.starterCode, hint)).toBe(false);
    }
  });
});

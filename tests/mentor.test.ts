import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiClient, AiRequest } from "../src/plugins/ai";
import { logger } from "../src/plugins/logger";
import { fallbackHint, MENTOR_DISCLAIMER } from "../src/services/mentor.prompts";
import { startTestApi, type TestApi } from "./helpers/testApi";

/**
 * B8: POST /mentor/hint, POST /mentor/explain. AI-плагин подменяется (`ApiConfig.ai`).
 * Эталонные ответы и скрытые тесты содержат маркер SECRET_ — он не должен попасть ни в промпт, ни в ответ.
 *
 * Курс (опубликован), модуль 1:
 *   L1: choice (с options.hints), code (открытый + скрытый тест), fill_blank (без hints), arena-задание
 *   L2: choice — закрыт у нового пользователя
 */

/** Фейковый AI: запоминает запросы, отвечает текстом или ошибкой. */
function fakeAi(reply: (req: AiRequest) => string | Error = () => "Подсказка от AI") {
  const calls: AiRequest[] = [];
  const ai: AiClient = {
    async complete(req) {
      calls.push(req);
      const result = reply(req);
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { ai, calls };
}

let api: TestApi;
let aiApi: TestApi;
let fake = fakeAi();

const ids = { l1: 0, l2: 0, choice: 0, code: 0, fill: 0, arena: 0, locked: 0 };
const CHOICE_HINTS = ["Подсказка первая", "Подсказка вторая", "Подсказка третья"];

async function insertId(db: TestApi["db"], sql: string, params: unknown[]): Promise<number> {
  const { rows } = await db.query<{ id: number }>(`${sql} returning id`, params);
  return rows[0]!.id;
}

async function seedFixture(t: TestApi) {
  const courseId = await insertId(
    t.db,
    "insert into courses (slug, title, description, language, level, is_published) values ('mt', 'mt', 'd', 'javascript', 'beginner', true)",
    [],
  );
  const moduleId = await insertId(t.db, "insert into modules (course_id, slug, title, position) values ($1, 'mt-m', 'M', 1)", [courseId]);
  const lesson = (slug: string, position: number, content: string) =>
    insertId(t.db, "insert into lessons (module_id, slug, title, content_md, position) values ($1, $2, $3, $4, $5)", [
      moduleId,
      slug,
      `Урок ${slug}`,
      content,
      position,
    ]);
  const exercise = (
    lessonId: number,
    slug: string,
    type: string,
    position: number,
    fields: { prompt: string; options?: unknown; answer: unknown; tests?: unknown; starter?: string; arena?: boolean },
  ) =>
    insertId(
      t.db,
      `insert into exercises (lesson_id, slug, type, prompt, starter_code, options, answer, tests, position, arena)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9, $10)`,
      [
        lessonId,
        slug,
        type,
        fields.prompt,
        fields.starter ?? null,
        fields.options === undefined ? null : JSON.stringify(fields.options),
        JSON.stringify(fields.answer),
        fields.tests === undefined ? null : JSON.stringify(fields.tests),
        position,
        fields.arena ?? false,
      ],
    );

  const result = { ...ids };
  result.l1 = await lesson("mt-l1", 1, "# Переменные\nПеременная — это коробка для значения.");
  result.l2 = await lesson("mt-l2", 2, "# Условия");
  result.choice = await exercise(result.l1, "mt-choice", "choice", 1, {
    prompt: "Как объявить константу?",
    options: { choices: ["let", "const"], hints: CHOICE_HINTS },
    answer: { index: 1, note: "SECRET_CHOICE" },
  });
  result.code = await exercise(result.l1, "mt-code", "code", 2, {
    prompt: "Напишите функцию sum(a, b).",
    starter: "function sum(a, b) {\n}",
    answer: { solution: "function sum(a, b) { return a + b } // SECRET_SOLUTION" },
    tests: [
      { name: "открытый тест", call: "sum(1, 2)", expected: 3 },
      { name: "SECRET_HIDDEN_NAME", call: "sum(SECRET_A, 1)", expected: "SECRET_EXPECTED", hidden: true },
    ],
  });
  result.fill = await exercise(result.l1, "mt-fill", "fill_blank", 3, {
    prompt: "Заполните пропуск.",
    starter: "___ x = 1;",
    answer: { values: ["SECRET_let"] },
  });
  result.arena = await exercise(result.l1, "mt-arena", "code", 4, {
    prompt: "Задача арены",
    answer: { solution: "SECRET_ARENA" },
    tests: [{ name: "t", call: "1", expected: 1 }],
    arena: true,
  });
  result.locked = await exercise(result.l2, "mt-locked", "choice", 1, {
    prompt: "Закрытое",
    options: { choices: ["a"] },
    answer: { index: 0 },
  });
  return result;
}

beforeAll(async () => {
  // Без AI (режим fallback) — как в production без ANTHROPIC_API_KEY.
  api = await startTestApi();
  Object.assign(ids, await seedFixture(api));
  // С AI: отдельная база, тот же фикстурный контент (id совпадают — базы чистые).
  aiApi = await startTestApi({ ai: { complete: (req) => fake.ai.complete(req) } });
  const aiIds = await seedFixture(aiApi);
  expect(aiIds).toEqual(ids);
});

beforeEach(async () => {
  await api.clearUsers();
  await aiApi.clearUsers();
  fake = fakeAi();
});

afterAll(async () => {
  await api?.stop();
  await aiApi?.stop();
});

let userCounter = 0;

async function newUser(t: TestApi): Promise<{ id: string; token: string }> {
  userCounter += 1;
  const res = await request(t.app)
    .post("/auth/register")
    .send({ email: `mt${userCounter}@codequest.dev`, password: "mentor-pass-1", name: "Ученик" });
  expect(res.status).toBe(201);
  return { id: res.body.data.user.id as string, token: res.body.data.token as string };
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const hint = (t: TestApi, token: string, body: object) => request(t.app).post("/mentor/hint").set(auth(token)).send(body);
const explain = (t: TestApi, token: string, body: object) => request(t.app).post("/mentor/explain").set(auth(token)).send(body);
const chat = (t: TestApi, token: string, body: object) => request(t.app).post("/mentor/chat").set(auth(token)).send(body);

async function hintRows(t: TestApi, userId: string) {
  const { rows } = await t.db.query<{ exercise_id: number }>("select exercise_id from hint_usage where user_id = $1", [userId]);
  return rows.map((r) => r.exercise_id);
}

describe("POST /mentor/hint — с AI", () => {
  it("ответ AI, уровень растёт 1 → 2 → 3 и дальше 3; каждый запрос пишет hint_usage", async () => {
    const user = await newUser(aiApi);
    const levels: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await hint(aiApi, user.token, { exerciseId: ids.code });
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ hint: "Подсказка от AI", level: expect.any(Number), source: "ai", disclaimer: MENTOR_DISCLAIMER.ru });
      levels.push(res.body.data.level);
    }
    expect(levels).toEqual([1, 2, 3, 3]);
    expect(await hintRows(aiApi, user.id)).toEqual([ids.code, ids.code, ids.code, ids.code]);
    expect(fake.calls.map((c) => c.prompt.includes("Уровень подсказки: 3"))).toEqual([false, false, true, true]);
  });

  it("промпт: условие, открытые тесты, код и ошибка ученика; без ответа и скрытых тестов", async () => {
    const user = await newUser(aiApi);
    const res = await hint(aiApi, user.token, {
      exerciseId: ids.code,
      code: "function sum(a, b) { return a - b }",
      error: "Пройдено тестов: 0 из 2.",
    });
    expect(res.status).toBe(200);

    const [call] = fake.calls;
    expect(call).toBeDefined();
    const all = `${call!.system}\n${call!.prompt}`;
    expect(all).toContain("Напишите функцию sum(a, b).");
    expect(all).toContain("sum(1, 2)");
    expect(all).toContain("return a - b");
    expect(all).toContain("Пройдено тестов: 0 из 2.");
    expect(all).not.toMatch(/SECRET_/);
    expect(call!.system).toMatch(/не (давай|пиши) готов/i);
    expect(JSON.stringify(res.body)).not.toMatch(/SECRET_/);
  });

  it("у чужих подсказок свой счётчик уровня", async () => {
    const a = await newUser(aiApi);
    const b = await newUser(aiApi);
    await hint(aiApi, a.token, { exerciseId: ids.code });
    await hint(aiApi, a.token, { exerciseId: ids.code });

    expect((await hint(aiApi, b.token, { exerciseId: ids.code })).body.data.level).toBe(1);
    expect((await hint(aiApi, a.token, { exerciseId: ids.choice })).body.data.level).toBe(1);
  });

  it("AI упал или ответил пусто → заранее написанная подсказка, ошибка в логе", async () => {
    const user = await newUser(aiApi);
    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      fake = fakeAi(() => new Error("сеть"));
      const failed = await hint(aiApi, user.token, { exerciseId: ids.choice });
      expect(failed.status).toBe(200);
      expect(failed.body.data).toEqual({ hint: CHOICE_HINTS[0], level: 1, source: "fallback", disclaimer: MENTOR_DISCLAIMER.ru });
      expect(spy).toHaveBeenCalled();

      fake = fakeAi(() => "   ");
      const empty = await hint(aiApi, user.token, { exerciseId: ids.choice });
      expect(empty.body.data).toMatchObject({ hint: CHOICE_HINTS[1], level: 2, source: "fallback" });
    } finally {
      spy.mockRestore();
    }
  });
});

describe("ответ AI с готовым решением заменяется", () => {
  it("hint: AI выдал эталон — ученик получает заранее написанную подсказку, в лог — warn", async () => {
    const spy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    try {
      fake = fakeAi(() => "Вот решение:\n```js\nfunction sum(a, b) { return a + b }\n```");
      const user = await newUser(aiApi);
      const res = await hint(aiApi, user.token, { exerciseId: ids.code });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ source: "fallback", level: 1 });
      expect(res.body.data.hint).not.toContain("return a + b");
      expect(res.body.data.hint).toContain(fallbackHint("code", null, 1));
      expect(spy).toHaveBeenCalledWith(expect.stringMatching(/решени/), expect.objectContaining({ endpoint: "hint" }));
    } finally {
      spy.mockRestore();
    }
  });

  it("chat по заданию: AI выдал эталон — офлайн-ответ; без задания проверка не применяется", async () => {
    const spy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    try {
      fake = fakeAi(() => "Держи: function sum(a, b) { return a + b }");
      const user = await newUser(aiApi);
      const withExercise = await chat(aiApi, user.token, { message: "реши за меня", exerciseId: ids.code });
      const general = await chat(aiApi, user.token, { message: "покажи пример функции" });

      expect(withExercise.body.data.source).toBe("fallback");
      expect(withExercise.body.data.reply).not.toContain("return a + b");
      expect(general.body.data).toMatchObject({ source: "ai", reply: "Держи: function sum(a, b) { return a + b }" });
    } finally {
      spy.mockRestore();
    }
  });

  it("обычная подсказка AI проходит без изменений", async () => {
    fake = fakeAi(() => "Подумай, что функция должна вернуть через return.");
    const user = await newUser(aiApi);
    const res = await hint(aiApi, user.token, { exerciseId: ids.code });

    expect(res.body.data).toMatchObject({ source: "ai", hint: "Подумай, что функция должна вернуть через return." });
  });
});

describe("POST /mentor/hint — без AI (fallback)", () => {
  it("подсказки из options.hints по уровню; задание без hints — общая подсказка по типу", async () => {
    const user = await newUser(api);
    const texts: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await hint(api, user.token, { exerciseId: ids.choice });
      expect(res.body.data).toMatchObject({ source: "fallback", disclaimer: MENTOR_DISCLAIMER.ru });
      texts.push(res.body.data.hint);
    }
    expect(texts).toEqual([CHOICE_HINTS[0], CHOICE_HINTS[1], CHOICE_HINTS[2], CHOICE_HINTS[2]]);

    const generic = await hint(api, user.token, { exerciseId: ids.fill });
    expect(generic.body.data).toEqual({ hint: fallbackHint("fill_blank", null, 1), level: 1, source: "fallback", disclaimer: MENTOR_DISCLAIMER.ru });
    expect(generic.body.data.hint.length).toBeGreaterThan(10);
    expect(JSON.stringify(generic.body)).not.toMatch(/SECRET_/);
  });

  it("общие подсказки есть для каждого типа и уровня", () => {
    for (const type of ["choice", "concept", "fill_blank", "predict_output", "code", "fix_bug"] as const) {
      for (const level of [1, 2, 3] as const) {
        expect(fallbackHint(type, null, level), `${type} ${level}`).toMatch(/\S{5,}/);
      }
    }
    // hints из options используются по уровню, недостающие уровни — последней подсказкой
    expect(fallbackHint("choice", ["раз"], 3)).toBe("раз");
    expect(fallbackHint("choice", ["раз", 5, ""] as unknown[], 2)).toBe("раз");
  });

  it("с текстом ошибки: объясняет, что она значит, и даёт подсказку уровня", async () => {
    const user = await newUser(api);
    const res = await hint(api, user.token, { exerciseId: ids.code, code: "function sum(a, b) { return summ; }", error: "ReferenceError: summ is not defined" });

    expect(res.body.data.source).toBe("fallback");
    expect(res.body.data.hint).toContain("summ");
    expect(res.body.data.hint).toMatch(/не объявлен|не существует/);
    expect(res.body.data.hint).toContain(fallbackHint("code", null, 1));
    expect(JSON.stringify(res.body)).not.toMatch(/SECRET_/);
  });

  it("подсказка снимает бонус ×1,5 за задание (B7)", async () => {
    const user = await newUser(api);
    await hint(api, user.token, { exerciseId: ids.choice });

    const res = await request(api.app).post(`/exercises/${ids.choice}/submit`).set(auth(user.token)).send({ answer: { index: 1 } });
    expect(res.body.data).toMatchObject({ status: "passed", xpAwarded: 5 });
  });
});

describe("POST /mentor/hint — ограничения", () => {
  it("задание Code Arena → 403 MENTOR_DISABLED, подсказка не записывается, AI не вызывается", async () => {
    const user = await newUser(aiApi);
    const res = await hint(aiApi, user.token, { exerciseId: ids.arena });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("MENTOR_DISABLED");
    expect(await hintRows(aiApi, user.id)).toEqual([]);
    expect(fake.calls).toHaveLength(0);
  });

  it("закрытый урок → 403 LESSON_LOCKED, нет задания → 404", async () => {
    const user = await newUser(aiApi);
    const locked = await hint(aiApi, user.token, { exerciseId: ids.locked });
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe("LESSON_LOCKED");

    expect((await hint(aiApi, user.token, { exerciseId: 999_999 })).status).toBe(404);
    expect(await hintRows(aiApi, user.id)).toEqual([]);
    expect(fake.calls).toHaveLength(0);
  });

  it("неверное тело → 400 с путями", async () => {
    const user = await newUser(aiApi);
    const cases: [object, string][] = [
      [{}, "body.exerciseId"],
      [{ exerciseId: "1" }, "body.exerciseId"],
      [{ exerciseId: ids.code, code: "x".repeat(20_001) }, "body.code"],
      [{ exerciseId: ids.code, error: "x".repeat(2_001) }, "body.error"],
    ];
    for (const [body, path] of cases) {
      const res = await hint(aiApi, user.token, body);
      expect(res.status, path).toBe(400);
      expect(res.body.error.details[0].path).toBe(path);
    }
  });

  it("без токена → 401", async () => {
    expect((await request(aiApi.app).post("/mentor/hint").send({ exerciseId: ids.code })).status).toBe(401);
    expect((await request(aiApi.app).post("/mentor/explain").send({ topic: "x" })).status).toBe(401);
  });
});

describe("POST /mentor/explain", () => {
  it("тема, код и теория урока попадают в промпт; ответ AI", async () => {
    fake = fakeAi(() => "Объяснение");
    const user = await newUser(aiApi);
    const res = await explain(aiApi, user.token, { lessonId: ids.l1, topic: "что такое const", code: "const x = 1;" });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ explanation: "Объяснение", source: "ai", disclaimer: MENTOR_DISCLAIMER.ru });
    const prompt = fake.calls[0]!.prompt;
    expect(prompt).toContain("Переменная — это коробка для значения.");
    expect(prompt).toContain("что такое const");
    expect(prompt).toContain("const x = 1;");
    expect(await hintRows(aiApi, user.id)).toEqual([]);
  });

  it("закрытый урок → 403, нет урока → 404, пустое тело → 400", async () => {
    const user = await newUser(aiApi);
    expect((await explain(aiApi, user.token, { lessonId: ids.l2 })).body.error.code).toBe("LESSON_LOCKED");
    expect((await explain(aiApi, user.token, { lessonId: 999_999 })).status).toBe(404);

    const empty = await explain(aiApi, user.token, {});
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe("VALIDATION_ERROR");
    expect((await explain(aiApi, user.token, { topic: "" })).status).toBe(400);
    expect((await explain(aiApi, user.token, { topic: "x".repeat(501) })).status).toBe(400);
    expect(fake.calls).toHaveLength(0);
  });

  it("без AI → офлайн-объяснение (source fallback), а не 503", async () => {
    const user = await newUser(api);
    const off = await explain(api, user.token, { topic: "Как работает цикл for?" });

    expect(off.status).toBe(200);
    expect(off.body.data).toMatchObject({ source: "fallback", disclaimer: MENTOR_DISCLAIMER.ru });
    expect(off.body.data.explanation).toMatch(/цикл/i);
  });

  it("офлайн: по уроку находит нужный абзац теории; код — разбор частых ошибок", async () => {
    const user = await newUser(api);
    const lesson = await explain(api, user.token, { lessonId: ids.l1, topic: "что такое переменная" });
    const code = await explain(api, user.token, { code: "function sum(a, b) {\n  console.log(a + b);\n}" });

    expect(lesson.body.data.explanation).toContain("Переменная — это коробка для значения.");
    expect(code.body.data.explanation).toMatch(/return/);
  });

  it("AI упал → офлайн-объяснение, ошибка в логе", async () => {
    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      fake = fakeAi(() => new Error("таймаут"));
      const aiUser = await newUser(aiApi);
      const failed = await explain(aiApi, aiUser.token, { topic: "циклы" });
      expect(failed.status).toBe(200);
      expect(failed.body.data.source).toBe("fallback");
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("POST /mentor/chat", () => {
  it("с AI: история диалога, контекст задания и код в запросе; без ответа и скрытых тестов", async () => {
    fake = fakeAi(() => "Ответ наставника");
    const user = await newUser(aiApi);
    const history = [
      { role: "user", content: "Привет, я застрял" },
      { role: "assistant", content: "Давай разберёмся" },
    ];
    const res = await chat(aiApi, user.token, { message: "Почему тест не проходит?", history, exerciseId: ids.code, code: "function sum(a, b) { return a - b }" });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ reply: "Ответ наставника", source: "ai", disclaimer: MENTOR_DISCLAIMER.ru });
    const call = fake.calls[0]!;
    expect(call.history).toEqual(history);
    expect(call.prompt).toContain("Почему тест не проходит?");
    expect(call.prompt).toContain("Напишите функцию sum(a, b).");
    expect(call.prompt).toContain("sum(1, 2)");
    expect(call.prompt).toContain("return a - b");
    expect(call.prompt).toContain("Переменная — это коробка для значения.");
    expect(call.system).toMatch(/не (давай|пиши) готов/i);
    expect(`${call.system}${call.prompt}`).not.toMatch(/SECRET_/);
  });

  it("вопрос по заданию считается подсказкой (снимает бонус), но записывается один раз", async () => {
    const user = await newUser(aiApi);
    await chat(aiApi, user.token, { message: "Что тут делать?", exerciseId: ids.choice });
    await chat(aiApi, user.token, { message: "А ещё?", exerciseId: ids.choice });

    expect(await hintRows(aiApi, user.id)).toEqual([ids.choice]);
    const res = await request(aiApi.app).post(`/exercises/${ids.choice}/submit`).set(auth(user.token)).send({ answer: { index: 1 } });
    expect(res.body.data.xpAwarded).toBe(5);
  });

  it("вопрос по уроку или без контекста подсказкой не считается", async () => {
    const user = await newUser(aiApi);
    await chat(aiApi, user.token, { message: "Объясни урок", lessonId: ids.l1 });
    await chat(aiApi, user.token, { message: "Что такое функция?" });

    expect(await hintRows(aiApi, user.id)).toEqual([]);
    expect(fake.calls[0]!.prompt).toContain("Переменная — это коробка для значения.");
  });

  it("без AI и при сбое AI — офлайн-ответ: разбор ошибки, теория урока, словарь тем", async () => {
    const user = await newUser(api);
    const error = await chat(api, user.token, { message: "У меня TypeError: Cannot read properties of undefined (reading 'length')" });
    const lesson = await chat(api, user.token, { message: "что такое переменная?", lessonId: ids.l1 });
    const topic = await chat(api, user.token, { message: "Зачем нужен массив?" });
    const unknown = await chat(api, user.token, { message: "абракадабра" });

    for (const r of [error, lesson, topic, unknown]) {
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ source: "fallback", disclaimer: MENTOR_DISCLAIMER.ru });
      expect(r.body.data.reply.length).toBeGreaterThan(20);
    }
    expect(error.body.data.reply).toMatch(/undefined/);
    expect(lesson.body.data.reply).toContain("Переменная — это коробка для значения.");
    expect(topic.body.data.reply).toMatch(/массив/i);

    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      fake = fakeAi(() => new Error("сеть"));
      const aiUser = await newUser(aiApi);
      const failed = await chat(aiApi, aiUser.token, { message: "Зачем нужен массив?" });
      expect(failed.body.data).toMatchObject({ source: "fallback" });
    } finally {
      spy.mockRestore();
    }
  });

  it("Code Arena → 403 MENTOR_DISABLED; закрытый урок → 403; нет задания → 404; AI не вызывается", async () => {
    const user = await newUser(aiApi);
    expect((await chat(aiApi, user.token, { message: "помоги", exerciseId: ids.arena })).body.error.code).toBe("MENTOR_DISABLED");
    expect((await chat(aiApi, user.token, { message: "помоги", exerciseId: ids.locked })).body.error.code).toBe("LESSON_LOCKED");
    expect((await chat(aiApi, user.token, { message: "помоги", lessonId: ids.l2 })).body.error.code).toBe("LESSON_LOCKED");
    expect((await chat(aiApi, user.token, { message: "помоги", exerciseId: 999_999 })).status).toBe(404);
    expect(await hintRows(aiApi, user.id)).toEqual([]);
    expect(fake.calls).toHaveLength(0);
  });

  it("неверное тело → 400: пустое сообщение, длинное, кривая история, оба контекста сразу", async () => {
    const user = await newUser(aiApi);
    const u = (content: string) => ({ role: "user", content });
    const a = (content: string) => ({ role: "assistant", content });
    const cases: object[] = [
      {},
      { message: "" },
      { message: "x".repeat(2_001) },
      { message: "q", history: [a("сначала ассистент")] },
      { message: "q", history: [u("1"), u("2")] },
      { message: "q", history: [u("последним должен быть ответ")] },
      { message: "q", history: Array.from({ length: 12 }, (_, i) => (i % 2 ? a("a") : u("u"))) },
      { message: "q", history: [u("x".repeat(4_001)), a("a")] },
      { message: "q", history: [{ role: "system", content: "x" }, a("a")] },
      { message: "q", exerciseId: ids.code, lessonId: ids.l1 },
    ];
    for (const body of cases) {
      const res = await chat(aiApi, user.token, body);
      expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
    }
    expect(fake.calls).toHaveLength(0);
  });

  it("без токена → 401", async () => {
    expect((await request(aiApi.app).post("/mentor/chat").send({ message: "x" })).status).toBe(401);
  });
});

describe("лимит запросов к /mentor/*", () => {
  it("20 запросов в минуту на пользователя (общий счётчик hint + explain + chat); 21-й → 429, другой пользователь не затронут", async () => {
    const user = await newUser(aiApi);
    for (let i = 0; i < 10; i += 1) expect((await hint(aiApi, user.token, { exerciseId: ids.code })).status).toBe(200);
    for (let i = 0; i < 5; i += 1) expect((await explain(aiApi, user.token, { topic: "циклы" })).status).toBe(200);
    for (let i = 0; i < 5; i += 1) expect((await chat(aiApi, user.token, { message: "циклы" })).status).toBe(200);

    const limited = await hint(aiApi, user.token, { exerciseId: ids.code });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("RATE_LIMITED");

    const other = await newUser(aiApi);
    expect((await hint(aiApi, other.token, { exerciseId: ids.code })).status).toBe(200);
  });
});

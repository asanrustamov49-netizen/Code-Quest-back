import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arenaExercises } from "../seeds/arena";
import { javascriptCourse } from "../seeds/course-js";
import { contentTranslations } from "../seeds/i18n";
import { seedDatabase } from "../seeds/seedDatabase";
import { parseAcceptLanguage } from "../src/i18n/locale";
import { MSG } from "../src/i18n/messages";
import { errorHandler } from "../src/middlewares/errorHandler";
import { localeMiddleware } from "../src/middlewares/locale";
import { createRateLimit } from "../src/middlewares/rateLimit";
import type { AiClient, AiRequest } from "../src/plugins/ai";
import { MENTOR_DISCLAIMER } from "../src/services/mentor.prompts";
import { startTestApi, type TestApi } from "./helpers/testApi";

/**
 * B11: язык ответов по Accept-Language (ky | ru | en, по умолчанию и запасной — ru).
 * Контент — настоящий seed с переводами; наставник — офлайн (без AI) и с поддельным AI.
 */

const { en, ky } = contentTranslations;
const CYRILLIC = /[\u0400-\u04ff]/;
const firstLesson = javascriptCourse.modules[0]!.lessons[0]!;
const choiceSeed = firstLesson.exercises.find((e) => e.type === "choice")!;

describe("parseAcceptLanguage", () => {
  it.each([
    [undefined, "ru"],
    ["", "ru"],
    ["en", "en"],
    ["ky", "ky"],
    ["EN-us", "en"],
    ["ky-KG,ru;q=0.8", "ky"],
    ["de, en;q=0.5", "en"],
    ["ru;q=0.3, en;q=0.9", "en"],
    ["de, fr", "ru"],
    ["*", "ru"],
  ])("%j → %s", (header, expected) => {
    expect(parseAcceptLanguage(header)).toBe(expected);
  });
});

describe("лимит запросов на трёх языках", () => {
  const app = express();
  app.use(localeMiddleware);
  app.get("/x", createRateLimit(1), (_req, res) => {
    res.json({ data: true });
  });
  app.use(errorHandler);

  it.each(["ru", "ky", "en"] as const)("429 — %s", async (locale) => {
    const agent = request(app);
    await agent.get("/x").set("X-Test", locale);
    const res = await agent.get("/x").set("Accept-Language", locale);
    expect(res.status).toBe(429);
    expect(res.body.error).toEqual({ code: "RATE_LIMITED", message: MSG.rateLimited[locale] });
  });
});

let api: TestApi;
let aiApi: TestApi;
const aiCalls: AiRequest[] = [];
let token = "";
let aiToken = "";

async function register(t: TestApi, email: string): Promise<string> {
  const res = await request(t.app).post("/auth/register").send({ email, password: "password123", name: "Ученик" });
  expect(res.status).toBe(201);
  return res.body.data.token as string;
}

const get = (path: string, locale?: string, t = api, auth = token) => {
  const req = request(t.app).get(path).set("Authorization", `Bearer ${auth}`);
  return locale === undefined ? req : req.set("Accept-Language", locale);
};
const post = (path: string, body: unknown, locale?: string, t = api, auth = token) => {
  const req = request(t.app).post(path).set("Authorization", `Bearer ${auth}`);
  return (locale === undefined ? req : req.set("Accept-Language", locale)).send(body as object);
};

async function idOf(path: string, slug: string): Promise<number> {
  const res = await get(path);
  const item = (res.body.data as { id: number; slug: string }[]).find((x) => x.slug === slug);
  return item!.id;
}

let courseId = 0;
let lessonId = 0;
let choiceId = 0;

beforeAll(async () => {
  const fakeAi: AiClient = {
    async complete(req) {
      aiCalls.push(req);
      return "Ответ AI";
    },
  };
  [api, aiApi] = await Promise.all([startTestApi(), startTestApi({ ai: fakeAi })]);
  await Promise.all([seedDatabase(api.db), seedDatabase(aiApi.db)]);
  [token, aiToken] = await Promise.all([register(api, "i18n@example.com"), register(aiApi, "i18n-ai@example.com")]);
  courseId = await idOf("/courses", javascriptCourse.slug);
  const course = await get(`/courses/${courseId}`);
  lessonId = course.body.data.modules[0].lessons[0].id;
  const lesson = await get(`/lessons/${lessonId}`);
  choiceId = lesson.body.data.exercises.find((e: { slug: string }) => e.slug === choiceSeed.slug).id;
}, 120_000);

afterAll(async () => {
  await Promise.all([api?.stop(), aiApi?.stop()]);
});

describe("seed пишет translations", () => {
  it("в колонке — ky и en", async () => {
    const { rows } = await api.db.query<{ translations: Record<string, { title: string }> }>(
      "select translations from lessons where slug = $1",
      [firstLesson.slug],
    );
    expect(rows[0]!.translations.en!.title).toBe(en.lessons[firstLesson.slug]!.title);
    expect(rows[0]!.translations.ky!.title).toBe(ky.lessons[firstLesson.slug]!.title);
  });
});

describe("заголовки ответа", () => {
  it.each([
    [undefined, "ru"],
    ["en", "en"],
    ["ky-KG", "ky"],
    ["de", "ru"],
  ])("Accept-Language %j → Content-Language %s, Vary: Accept-Language", async (header, locale) => {
    const req = request(api.app).get("/health");
    const res = await (header === undefined ? req : req.set("Accept-Language", header));
    expect(res.headers["content-language"]).toBe(locale);
    expect(res.headers.vary).toMatch(/Accept-Language/);
  });
});

describe("контент на трёх языках", () => {
  it("курс и модуль", async () => {
    const enRes = await get(`/courses/${courseId}`, "en");
    expect(enRes.body.data.title).toBe(en.courses[javascriptCourse.slug]!.title);
    expect(enRes.body.data.modules[0].title).toBe(en.modules[javascriptCourse.modules[0]!.slug]!.title);
    const kyRes = await get(`/courses/${courseId}`, "ky");
    expect(kyRes.body.data.title).toBe(ky.courses[javascriptCourse.slug]!.title);
    const ruRes = await get(`/courses/${courseId}`);
    expect(ruRes.body.data.title).toBe(javascriptCourse.title);
    const unknown = await get(`/courses/${courseId}`, "de");
    expect(unknown.body.data.title).toBe(javascriptCourse.title);
  });

  it("урок и задания", async () => {
    const res = await get(`/lessons/${lessonId}`, "en");
    expect(res.body.data.title).toBe(en.lessons[firstLesson.slug]!.title);
    expect(res.body.data.contentMd).toBe(en.lessons[firstLesson.slug]!.contentMd);
    const choice = res.body.data.exercises.find((e: { slug: string }) => e.slug === choiceSeed.slug);
    expect(choice.prompt).toBe(en.exercises[choiceSeed.slug]!.prompt);
    expect(choice.choices).toEqual(en.exercises[choiceSeed.slug]!.choices);
  });

  it("нет перевода → русский по каждому полю", async () => {
    await api.db.query("update lessons set translations = $1::jsonb where slug = $2", [
      JSON.stringify({ en: { title: "Only title" } }),
      firstLesson.slug,
    ]);
    try {
      const res = await get(`/lessons/${lessonId}`, "en");
      expect(res.body.data.title).toBe("Only title");
      expect(res.body.data.contentMd).toBe(firstLesson.contentMd);
      const ky = await get(`/lessons/${lessonId}`, "ky");
      expect(ky.body.data.title).toBe(firstLesson.title);
    } finally {
      await seedDatabase(api.db);
    }
  });

  it("клиенту уходят только переводимые поля: остальное из translations не утекает", async () => {
    await api.db.query("update exercises set translations = $1::jsonb where slug = $2", [
      JSON.stringify({ en: { prompt: "P", answer: "SECRET_T", hints: ["SECRET_H1", "SECRET_H2", "SECRET_H3"] } }),
      choiceSeed.slug,
    ]);
    try {
      for (const path of [`/exercises/${choiceId}`, `/lessons/${lessonId}`]) {
        const res = await get(path, "en");
        expect(res.status).toBe(200);
        expect(JSON.stringify(res.body)).not.toContain("SECRET_");
      }
    } finally {
      await seedDatabase(api.db);
    }
  });

  it("Arena: имена скрытых тестов и закрытый разбор из translations не утекают", async () => {
    const seed = arenaExercises.find((e) => e.slug === "arena-palindrome")!;
    const openCount = seed.tests.filter((t) => !t.hidden).length;
    const names = seed.tests.map((t, i) => (t.hidden ? `SECRET_HIDDEN_${i}` : `open ${i}`));
    await api.db.query("update exercises set translations = $1::jsonb where slug = $2", [
      JSON.stringify({ en: { prompt: "P", tests: names, explanation: "SECRET_E" } }),
      seed.slug,
    ]);
    try {
      const list = await get("/arena", "en");
      expect(JSON.stringify(list.body)).not.toContain("SECRET_");
      const id = list.body.data.find((e: { slug: string }) => e.slug === seed.slug).id;
      const one = await get(`/exercises/${id}`, "en");
      expect(JSON.stringify(one.body)).not.toContain("SECRET_");
      expect(one.body.data.tests.map((t: { name: string }) => t.name)).toEqual(names.slice(0, openCount));
      const submit = await post(`/exercises/${id}/submit`, { answer: { code: "function isPalindrome() { return 1; }" } }, "en");
      expect(submit.status).toBe(200);
      expect(JSON.stringify(submit.body)).not.toContain("SECRET_");
      const review = await get(`/exercises/${id}/review`, "en");
      expect(review.status).toBe(403);
      expect(JSON.stringify(review.body)).not.toContain("SECRET_");
    } finally {
      await seedDatabase(api.db);
    }
  });

  it("задание урока: скрытый тест первым — открытые имена по исходному номеру, в AI маркер не попадает", async () => {
    const codeSeed = firstLesson.exercises.find((e) => e.type === "code")!;
    if (codeSeed.type !== "code") throw new Error("в первом уроке нет задания code");
    const tests = [{ name: "скрытый", call: "SECRET_CALL", expected: "SECRET_EXPECTED", hidden: true }, ...codeSeed.tests];
    const names = ["SECRET_HIDDEN", ...codeSeed.tests.map((_, i) => `open ${i}`)];
    await aiApi.db.query("update exercises set tests = $1::jsonb, translations = $2::jsonb where slug = $3", [
      JSON.stringify(tests),
      JSON.stringify({ en: { prompt: "P", tests: names } }),
      codeSeed.slug,
    ]);
    try {
      const lesson = await get(`/lessons/${lessonId}`, "en", aiApi, aiToken);
      expect(JSON.stringify(lesson.body)).not.toContain("SECRET_");
      const exercise = lesson.body.data.exercises.find((e: { slug: string }) => e.slug === codeSeed.slug);
      expect(exercise.tests.map((t: { name: string }) => t.name)).toEqual(names.slice(1));
      const one = await get(`/exercises/${exercise.id}`, "en", aiApi, aiToken);
      expect(JSON.stringify(one.body)).not.toContain("SECRET_");

      const submit = await post(`/exercises/${exercise.id}/submit`, { answer: { code: codeSeed.answer.solution } }, "en", aiApi, aiToken);
      expect(submit.status).toBe(200);
      expect(JSON.stringify(submit.body)).not.toContain("SECRET_");
      expect(submit.body.data.tests[0]).toEqual({ name: "Hidden test 1", passed: false, hidden: true });
      expect(submit.body.data.tests[1].name).toBe("open 0");

      aiCalls.length = 0;
      const hint = await post("/mentor/hint", { exerciseId: exercise.id, code: "let x" }, "en", aiApi, aiToken);
      expect(hint.status).toBe(200);
      expect(JSON.stringify(aiCalls)).not.toContain("SECRET_");
      expect(aiCalls[0]!.prompt).toContain(codeSeed.tests[0]!.call);
    } finally {
      await seedDatabase(aiApi.db);
    }
  });

  it("ответ по индексу не зависит от языка, обратная связь — на языке запроса", async () => {
    const wrong = choiceSeed.type === "choice" ? (choiceSeed.answer.index + 1) % choiceSeed.options.choices.length : 0;
    const enRes = await post(`/exercises/${choiceId}/submit`, { answer: { index: wrong } }, "en");
    expect(enRes.status).toBe(200);
    expect(enRes.body.data.passed).toBe(false);
    expect(enRes.body.data.feedback).not.toMatch(CYRILLIC);
    const kyRes = await post(`/exercises/${choiceId}/submit`, { answer: { index: wrong } }, "ky");
    expect(kyRes.body.data.feedback).toMatch(/^Туура эмес./);
  });

  it("Arena: условие, имена тестов, «Hidden test» и разбор", async () => {
    const seed = arenaExercises[0]!;
    const list = await get("/arena", "en");
    const item = list.body.data.find((e: { slug: string }) => e.slug === seed.slug);
    expect(item.prompt).toBe(en.exercises[seed.slug]!.prompt);

    const code = "function fizzBuzz(n) { return 'x'; }";
    let res = await post(`/exercises/${item.id}/submit`, { answer: { code } }, "en");
    expect(res.status).toBe(200);
    expect(res.body.data.feedback).not.toMatch(CYRILLIC);
    const hidden = res.body.data.tests.filter((t: { hidden: boolean }) => t.hidden);
    expect(hidden.map((t: { name: string }) => t.name)).toEqual(["Hidden test 1", "Hidden test 2"]);
    res = await post(`/exercises/${item.id}/submit`, { answer: { code } }, "ky");
    expect(res.body.data.tests.find((t: { hidden: boolean }) => t.hidden).name).toBe("Жашыруун тест 1");
    await post(`/exercises/${item.id}/submit`, { answer: { code } });

    const review = await get(`/exercises/${item.id}/review`, "en");
    expect(review.status).toBe(200);
    expect(review.body.data.explanation).toBe(en.exercises[seed.slug]!.explanation);
    expect(review.body.data.tests.map((t: { name: string }) => t.name)).toEqual(en.exercises[seed.slug]!.tests);
    const ruReview = await get(`/exercises/${item.id}/review`);
    expect(ruReview.body.data.explanation).toBe(seed.answer.explanation);
    // Разбор на любом языке отдаёт исходное решение и тесты: код не переводится.
    expect(review.body.data.solution).toBe(ruReview.body.data.solution);
  });

  it("достижения", async () => {
    const res = await get("/achievements", "ky");
    const first = res.body.data.find((a: { code: string }) => a.code === "first_lesson");
    expect(first.title).toBe(ky.achievements.first_lesson!.title);
    expect(first.description).toBe(ky.achievements.first_lesson!.description);
  });

  it("проекты: список, чек-лист, тесты", async () => {
    const id = await idOf("/projects", "quiz-game");
    const res = await get(`/projects/${id}`, "en");
    expect(res.body.data.description).toBe(en.projects["quiz-game"]!.description);
    expect(res.body.data.checklist.map((c: { text: string }) => c.text)).toEqual(en.projects["quiz-game"]!.checklist);
    expect(res.body.data.requiredModule.title).toBe(en.modules["js-conditions"]!.title);
    const names = res.body.data.tests.map((t: { name: string }) => t.name);
    for (const name of names) expect(en.projects["quiz-game"]!.tests).toContain(name);
  });
});

describe("ошибки на трёх языках", () => {
  it.each(["ru", "ky", "en"] as const)("401 и 404 маршрута — %s", async (locale) => {
    const unauth = await request(api.app).get("/courses").set("Accept-Language", locale);
    expect(unauth.status).toBe(401);
    expect(unauth.body.error).toEqual({ code: "UNAUTHORIZED", message: MSG.unauthorized[locale] });
    const missing = await request(api.app).get("/nope").set("Accept-Language", locale);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("NOT_FOUND");
    expect(missing.body.error.message).toContain("/nope");
  });

  it("VALIDATION_ERROR: сообщения zod и свои ключи на языке запроса", async () => {
    const ruRes = await request(api.app).post("/auth/register").send({ email: "bad", password: "1", name: "x" });
    const enRes = await request(api.app)
      .post("/auth/register")
      .set("Accept-Language", "en")
      .send({ email: "bad", password: "1", name: "x" });
    const kyRes = await request(api.app)
      .post("/auth/register")
      .set("Accept-Language", "ky")
      .send({ email: "bad", password: "1", name: "x" });
    for (const [res, locale] of [[ruRes, "ru"], [enRes, "en"], [kyRes, "ky"]] as const) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      expect(res.body.error.message).toBe(MSG.validation[locale]);
      expect(res.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual(["body.email", "body.password"]);
    }
    const message = (res: request.Response, path: string) =>
      res.body.error.details.find((d: { path: string }) => d.path === path).message as string;
    expect(message(enRes, "body.password")).not.toMatch(CYRILLIC);
    expect(message(ruRes, "body.password")).toMatch(CYRILLIC);
    expect(message(kyRes, "body.password")).toMatch(/[өүң]/);
    expect(message(kyRes, "body.email")).toMatch(CYRILLIC);

    // Свой ключ сообщения (refine): пустой PATCH /auth/me.
    const empty = await request(api.app).patch("/auth/me").set("Authorization", `Bearer ${token}`).set("Accept-Language", "en").send({});
    expect(empty.status).toBe(400);
    expect(empty.body.error.details[0].message).not.toMatch(CYRILLIC);
    expect(empty.body.error.details[0].message).not.toMatch(/^i18n:/);
  });

  it.each(["ru", "ky", "en"] as const)("INVALID_JSON — %s", async (locale) => {
    const res = await request(api.app)
      .post("/auth/login")
      .set("Accept-Language", locale)
      .set("Content-Type", "application/json")
      .send("{bad");
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({ code: "INVALID_JSON", message: MSG.invalidJson[locale] });
  });
});

describe("PATCH /auth/me: locale", () => {
  it("сохраняет ky | ru | en", async () => {
    for (const locale of ["ky", "en", "ru"]) {
      const res = await request(api.app).patch("/auth/me").set("Authorization", `Bearer ${token}`).send({ locale });
      expect(res.status).toBe(200);
      expect(res.body.data.profile.locale).toBe(locale);
    }
  });

  it.each(["kg", "en-US", "", "RU"])("%j → 400", async (locale) => {
    const res = await request(api.app).patch("/auth/me").set("Authorization", `Bearer ${token}`).send({ locale });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe("body.locale");
  });

  it("locale профиля не меняет язык ответов: решает Accept-Language", async () => {
    await request(api.app).patch("/auth/me").set("Authorization", `Bearer ${token}`).send({ locale: "en" });
    try {
      const res = await get(`/lessons/${lessonId}`);
      expect(res.headers["content-language"]).toBe("ru");
      expect(res.body.data.title).toBe(firstLesson.title);
    } finally {
      await request(api.app).patch("/auth/me").set("Authorization", `Bearer ${token}`).send({ locale: "ru" });
    }
  });
});

describe("наставник на языке запроса", () => {
  it("офлайн-подсказка и disclaimer — en и ky", async () => {
    const enRes = await post("/mentor/hint", { exerciseId: choiceId }, "en");
    expect(enRes.status).toBe(200);
    expect(enRes.body.data.source).toBe("fallback");
    expect(enRes.body.data.disclaimer).toBe(MENTOR_DISCLAIMER.en);
    expect(enRes.body.data.hint).toContain(en.hints[choiceSeed.slug]![0]);
    expect(enRes.body.data.hint).not.toMatch(CYRILLIC);

    const kyRes = await post("/mentor/hint", { exerciseId: choiceId }, "ky");
    expect(kyRes.body.data.disclaimer).toBe(MENTOR_DISCLAIMER.ky);
    expect(kyRes.body.data.hint).toContain(ky.hints[choiceSeed.slug]![1]);
  });

  it("офлайн explain и chat — en", async () => {
    const explain = await post("/mentor/explain", { code: "let x = 1;\nconsole.log(y);", topic: "loop" }, "en");
    expect(explain.status).toBe(200);
    expect(explain.body.data.source).toBe("fallback");
    expect(explain.body.data.explanation).not.toMatch(CYRILLIC);
    expect(explain.body.data.disclaimer).toBe(MENTOR_DISCLAIMER.en);

    const chat = await post("/mentor/chat", { message: "What is a variable?", lessonId }, "en");
    expect(chat.status).toBe(200);
    expect(chat.body.data.source).toBe("fallback");
    expect(chat.body.data.reply.length).toBeGreaterThan(0);
    expect(chat.body.data.disclaimer).toBe(MENTOR_DISCLAIMER.en);
  });

  it("офлайн-ошибка ReferenceError объясняется на кыргызском", async () => {
    const res = await post("/mentor/explain", { topic: "ReferenceError: y is not defined" }, "ky");
    expect(res.status).toBe(200);
    expect(res.body.data.explanation).toMatch(/[өүң]/);
  });

  it("AI получает языковое правило и переведённое условие", async () => {
    aiCalls.length = 0;
    const lesson = await get(`/lessons/${lessonId}`, undefined, aiApi, aiToken);
    const id = lesson.body.data.exercises.find((e: { slug: string }) => e.slug === choiceSeed.slug).id;
    const res = await post("/mentor/hint", { exerciseId: id }, "ky", aiApi, aiToken);
    expect(res.status).toBe(200);
    expect(res.body.data.source).toBe("ai");
    expect(res.body.data.disclaimer).toBe(MENTOR_DISCLAIMER.ky);
    expect(aiCalls[0]!.system).toContain("кыргызский");
    expect(aiCalls[0]!.prompt).toContain(ky.exercises[choiceSeed.slug]!.prompt);

    await post("/mentor/explain", { topic: "closures" }, "en", aiApi, aiToken);
    expect(aiCalls[1]!.system).toContain("Response language: English");
    await post("/mentor/explain", { topic: "замыкания" }, undefined, aiApi, aiToken);
    expect(aiCalls[2]!.system).toContain("Язык ответа: русский");
  });
});

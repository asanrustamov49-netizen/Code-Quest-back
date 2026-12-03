import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "../src/plugins/logger";
import { startTestApi, type TestApi } from "./helpers/testApi";

/**
 * B4: GET /lessons/:id, GET /exercises/:id, POST /exercises/:id/submit.
 * Своя фикстура. Эталонные ответы, подсказки и скрытые тесты содержат маркер SECRET_ —
 * он не должен появиться ни в одном ответе API.
 *
 * Курс «Фикстура» (опубликован), модуль 1:
 *   L1 (pos 1): choice, concept, fill_blank, predict_output
 *   L2 (pos 2): code (открытый + скрытый тест), fix_bug — закрыт у нового пользователя
 * Курс «Черновик» (не опубликован): урок + choice.
 */
let api: TestApi;

const ids = { l1: 0, l2: 0, draftLesson: 0, choice: 0, concept: 0, fill: 0, predict: 0, code: 0, fix: 0, draftEx: 0 };

const SECRET_RE = /SECRET_|"answer"|solution|hints?\b/i;

async function insertId(sql: string, params: unknown[]): Promise<number> {
  const { rows } = await api.db.query<{ id: number }>(`${sql} returning id`, params);
  return rows[0]!.id;
}

beforeAll(async () => {
  api = await startTestApi();

  const course = (slug: string, published: boolean) =>
    insertId(
      "insert into courses (slug, title, description, language, level, is_published) values ($1, $1, 'd', 'javascript', 'beginner', $2)",
      [slug, published],
    );
  const mod = (courseId: number, slug: string) =>
    insertId("insert into modules (course_id, slug, title, position) values ($1, $2, $2, 1)", [courseId, slug]);
  const lesson = (moduleId: number, slug: string, position: number) =>
    insertId(
      "insert into lessons (module_id, slug, title, content_md, position, xp_reward) values ($1, $2, $3, $4, $5, 20)",
      [moduleId, slug, `Урок ${slug}`, `# Теория ${slug}`, position],
    );
  const exercise = (
    lessonId: number,
    slug: string,
    type: string,
    position: number,
    fields: { starter?: string; options?: unknown; answer: unknown; tests?: unknown },
  ) =>
    insertId(
      `insert into exercises (lesson_id, slug, type, prompt, starter_code, options, answer, tests, xp_reward, position)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, 5, $9)`,
      [
        lessonId,
        slug,
        type,
        `Условие ${slug}`,
        fields.starter ?? null,
        fields.options === undefined ? null : JSON.stringify(fields.options),
        JSON.stringify(fields.answer),
        fields.tests === undefined ? null : JSON.stringify(fields.tests),
        position,
      ],
    );

  const courseId = await course("ex-fixture", true);
  const moduleId = await mod(courseId, "ex-m1");
  ids.l1 = await lesson(moduleId, "ex-l1", 1);
  ids.l2 = await lesson(moduleId, "ex-l2", 2);

  // Вставка не по порядку: задания обязаны идти по position.
  ids.predict = await exercise(ids.l1, "ex-predict", "predict_output", 4, {
    starter: 'console.log("SECRET_OUT");\nconsole.log(40 + 2);',
    answer: { output: "SECRET_OUT\n42" },
  });
  ids.choice = await exercise(ids.l1, "ex-choice", "choice", 1, {
    options: { choices: ["a", "b", "c"], hints: ["SECRET_HINT"] },
    answer: { index: 2 },
  });
  ids.concept = await exercise(ids.l1, "ex-concept", "concept", 2, {
    options: { choices: ["x", "y"] },
    answer: { index: 0 },
  });
  ids.fill = await exercise(ids.l1, "ex-fill", "fill_blank", 3, {
    starter: "___ x = ___;",
    answer: { values: ["SECRET_let", "1 + 2"] },
  });
  ids.code = await exercise(ids.l2, "ex-code", "code", 1, {
    starter: "// напишите sum\n",
    answer: { solution: "SECRET_SOLUTION" },
    tests: [
      { name: "открытый тест", call: "sum(1, 2)", expected: 3 },
      { name: "SECRET_HIDDEN", call: "sum(-1, 1)", expected: 0, hidden: true },
    ],
  });
  ids.fix = await exercise(ids.l2, "ex-fix", "fix_bug", 2, {
    starter: "function f() { return 1 }",
    answer: { solution: "SECRET_FIX" },
    tests: [{ name: "f()", call: "f()", expected: 2 }],
  });

  const draftModule = await mod(await course("ex-draft", false), "ex-draft-m1");
  ids.draftLesson = await lesson(draftModule, "ex-draft-l1", 1);
  ids.draftEx = await exercise(ids.draftLesson, "ex-draft-choice", "choice", 1, { options: { choices: ["a"] }, answer: { index: 0 } });
});

beforeEach(async () => {
  await api.clearUsers();
});

afterAll(async () => {
  await api?.stop();
});

let userCounter = 0;

async function newUser(): Promise<{ id: string; token: string }> {
  userCounter += 1;
  const res = await request(api.app)
    .post("/auth/register")
    .send({ email: `ex${userCounter}@codequest.dev`, password: "exercise-pass-1", name: "Ученик" });
  expect(res.status).toBe(201);
  return { id: res.body.data.user.id as string, token: res.body.data.token as string };
}

function get(path: string, token?: string) {
  const req = request(api.app).get(path);
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
}

function submit(exerciseId: number, body: unknown, token: string) {
  return request(api.app).post(`/exercises/${exerciseId}/submit`).set("Authorization", `Bearer ${token}`).send(body as object);
}

async function completeLesson(userId: string, lessonId: number) {
  await api.db.query("insert into user_progress (user_id, lesson_id, status) values ($1, $2, 'completed')", [userId, lessonId]);
}

describe("GET /lessons/:id", () => {
  it("401 без токена", async () => {
    expect((await get(`/lessons/${ids.l1}`)).status).toBe(401);
  });

  it("открытый урок: теория и задания по position без ответов, подсказок и скрытых тестов", async () => {
    const { token } = await newUser();
    const res = await get(`/lessons/${ids.l1}`, token);

    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data).toMatchObject({
      id: ids.l1,
      slug: "ex-l1",
      title: "Урок ex-l1",
      contentMd: "# Теория ex-l1",
      position: 1,
      xpReward: 20,
      status: "current",
    });
    expect(typeof data.courseId).toBe("number");
    expect(typeof data.moduleId).toBe("number");
    expect(data.exercises.map((e: { slug: string }) => e.slug)).toEqual(["ex-choice", "ex-concept", "ex-fill", "ex-predict"]);
    expect(data.exercises[0]).toEqual({
      id: ids.choice,
      lessonId: ids.l1,
      slug: "ex-choice",
      type: "choice",
      position: 1,
      xpReward: 5,
      prompt: "Условие ex-choice",
      starterCode: null,
      choices: ["a", "b", "c"],
      tests: null,
      solved: false,
    });
    expect(data.exercises[2]).toMatchObject({ type: "fill_blank", starterCode: "___ x = ___;", choices: null, tests: null });
    // В стартовом коде predict_output маркер есть по замыслу — проверяем остальное тело.
    const withoutStarter = JSON.stringify({ ...data, exercises: data.exercises.map((e: object) => ({ ...e, starterCode: null })) });
    expect(withoutStarter).not.toMatch(SECRET_RE);
  });

  it("solved: true только у заданий, решённых этим пользователем (прогресс виден после перезагрузки)", async () => {
    const a = await newUser();
    const b = await newUser();
    await submit(ids.choice, { answer: { index: 2 } }, a.token);
    await submit(ids.concept, { answer: { index: 0 } }, a.token);
    await submit(ids.concept, { answer: { index: 1 } }, a.token);

    const own = (await get(`/lessons/${ids.l1}`, a.token)).body.data.exercises;
    const foreign = (await get(`/lessons/${ids.l1}`, b.token)).body.data.exercises;

    expect(own.map((e: { solved: boolean }) => e.solved)).toEqual([true, true, false, false]);
    expect(foreign.map((e: { solved: boolean }) => e.solved)).toEqual([false, false, false, false]);
  });

  it("закрытый урок → 403 LESSON_LOCKED, после прохождения предыдущего — 200", async () => {
    const user = await newUser();
    const locked = await get(`/lessons/${ids.l2}`, user.token);
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe("LESSON_LOCKED");

    await completeLesson(user.id, ids.l1);
    const open = await get(`/lessons/${ids.l2}`, user.token);
    expect(open.status).toBe(200);
    expect(open.body.data.status).toBe("current");
    expect((await get(`/lessons/${ids.l1}`, user.token)).body.data.status).toBe("completed");
  });

  it("code / fix_bug: стартовый код и только открытые тесты", async () => {
    const user = await newUser();
    await completeLesson(user.id, ids.l1);
    const res = await get(`/lessons/${ids.l2}`, user.token);

    expect(res.body.data.exercises[0]).toMatchObject({
      type: "code",
      starterCode: "// напишите sum\n",
      choices: null,
      tests: [{ name: "открытый тест", call: "sum(1, 2)", expected: 3 }],
    });
    expect(res.body.data.exercises[1]).toMatchObject({ type: "fix_bug", tests: [{ name: "f()", call: "f()", expected: 2 }] });
    expect(JSON.stringify(res.body)).not.toMatch(SECRET_RE);
  });

  it("урок неопубликованного курса и несуществующий → 404, кривой id → 400", async () => {
    const { token } = await newUser();
    expect((await get(`/lessons/${ids.draftLesson}`, token)).status).toBe(404);
    expect((await get("/lessons/999999", token)).status).toBe(404);
    const bad = await get("/lessons/abc", token);
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe("params.id");
  });
});

describe("GET /exercises/:id", () => {
  it("задание открытого урока — без ответа", async () => {
    const { token } = await newUser();
    const res = await get(`/exercises/${ids.choice}`, token);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: ids.choice, type: "choice", choices: ["a", "b", "c"] });
    expect(JSON.stringify(res.body)).not.toMatch(SECRET_RE);
  });

  it("задание закрытого урока → 403, черновика и несуществующее → 404", async () => {
    const { token } = await newUser();
    expect((await get(`/exercises/${ids.code}`, token)).body.error.code).toBe("LESSON_LOCKED");
    expect((await get(`/exercises/${ids.draftEx}`, token)).status).toBe(404);
    expect((await get("/exercises/999999", token)).status).toBe(404);
    expect((await get("/exercises/0", token)).status).toBe(400);
  });
});

describe("POST /exercises/:id/submit", () => {
  it.each([
    ["choice", () => ids.choice, { index: 2 }, { index: 1 }],
    ["concept", () => ids.concept, { index: 0 }, { index: 1 }],
    ["fill_blank", () => ids.fill, { values: ["SECRET_let", "1 + 2"] }, { values: ["SECRET_let", "3"] }],
    ["predict_output", () => ids.predict, { output: "SECRET_OUT\n42" }, { output: "SECRET_OUT\n41" }],
  ])("%s: верный → passed, неверный → failed без раскрытия ответа", async (_type, id, right, wrong) => {
    const { token } = await newUser();

    const ok = await submit(id(), { answer: right }, token);
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual({
      status: "passed",
      passed: true,
      feedback: expect.any(String),
      lessonCompleted: false,
      xpAwarded: 8, // xp_reward 5 × 1,5 без подсказки (B7)
      levelUp: false,
      newAchievements: [],
    });

    const bad = await submit(id(), { answer: wrong }, token);
    expect(bad.status).toBe(200);
    expect(bad.body.data).toMatchObject({ status: "failed", passed: false, xpAwarded: 0, newAchievements: [] });
    expect(bad.body.data.feedback).not.toBe(ok.body.data.feedback);
    expect(JSON.stringify(bad.body)).not.toMatch(SECRET_RE);
  });

  it("fill_blank нормализует пробелы, но учитывает регистр и число пропусков", async () => {
    const { token } = await newUser();
    const check = async (values: unknown) => (await submit(ids.fill, { answer: { values } }, token)).body.data?.status;

    expect(await check(["  SECRET_let ", "1   +\t2"])).toBe("passed");
    expect(await check(["SECRET_let", "1+2"])).toBe("failed");
    expect(await check(["secret_let", "1 + 2"])).toBe("failed");
    expect(await check(["SECRET_let"])).toBe("failed");
  });

  it("predict_output не учитывает \\r\\n, хвостовые пробелы и пустые строки по краям", async () => {
    const { token } = await newUser();
    const res = await submit(ids.predict, { answer: { output: "\nSECRET_OUT  \r\n42\n\n" } }, token);
    expect(res.body.data.status).toBe("passed");
  });

  it("каждая попытка сохраняется в submissions с пользователем из токена", async () => {
    const user = await newUser();
    await submit(ids.choice, { answer: { index: 0 } }, user.token);
    await submit(ids.choice, { answer: { index: 2 } }, user.token);

    const { rows } = await api.db.query(
      "select user_id, exercise_id, answer, status, used_hint from submissions where user_id = $1 order by id",
      [user.id],
    );
    expect(rows).toEqual([
      { user_id: user.id, exercise_id: ids.choice, answer: { index: 0 }, status: "failed", used_hint: false },
      { user_id: user.id, exercise_id: ids.choice, answer: { index: 2 }, status: "passed", used_hint: false },
    ]);
  });

  it("неверная форма ответа → 400 VALIDATION_ERROR с путём body.answer…, попытка не сохраняется", async () => {
    const user = await newUser();
    const cases: [number, unknown, string][] = [
      [ids.choice, {}, "body.answer"],
      [ids.choice, { answer: null }, "body.answer"],
      [ids.choice, { answer: { index: "2" } }, "body.answer.index"],
      [ids.choice, { answer: { index: -1 } }, "body.answer.index"],
      [ids.concept, { answer: { values: ["x"] } }, "body.answer.index"],
      [ids.fill, { answer: { values: "SECRET_let" } }, "body.answer.values"],
      [ids.fill, { answer: { values: Array(21).fill("x") } }, "body.answer.values"],
      [ids.predict, { answer: { output: 42 } }, "body.answer.output"],
      [ids.predict, { answer: { output: "x".repeat(10_001) } }, "body.answer.output"],
    ];
    for (const [id, body, path] of cases) {
      const res = await submit(id, body, user.token);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      expect(res.body.error.details[0].path, JSON.stringify(body)).toBe(path);
      expect(JSON.stringify(res.body)).not.toMatch(SECRET_RE);
    }

    const { rows } = await api.db.query("select count(*)::int as n from submissions where user_id = $1", [user.id]);
    expect(rows[0]?.n).toBe(0);
  });

  it("code: верное решение → passed, тесты с открытыми значениями, скрытый — без условия", async () => {
    const user = await newUser();
    await completeLesson(user.id, ids.l1);
    const res = await submit(ids.code, { answer: { code: 'function sum(a, b) { console.log("отладка"); return a + b }' } }, user.token);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      status: "passed",
      passed: true,
      feedback: "Все тесты пройдены!",
      tests: [
        { name: "открытый тест", passed: true, hidden: false, expected: 3, actual: 3 },
        { name: "Скрытый тест 1", passed: true, hidden: true },
      ],
      output: "отладка\nотладка",
      lessonCompleted: false,
      xpAwarded: 8, // xp_reward 5 × 1,5 без подсказки (B7)
      levelUp: false,
      newAchievements: [],
    });
    expect(JSON.stringify(res.body)).not.toMatch(SECRET_RE);
  });

  it("code: неверное решение → failed, actual открытого теста, скрытый не раскрывается; попытка с result сохраняется", async () => {
    const user = await newUser();
    await completeLesson(user.id, ids.l1);
    const res = await submit(ids.code, { answer: { code: "function sum(a, b) { return a * b }" } }, user.token);

    expect(res.body.data).toMatchObject({ status: "failed", passed: false, feedback: "Пройдено тестов: 0 из 2." });
    expect(res.body.data.tests).toEqual([
      { name: "открытый тест", passed: false, hidden: false, expected: 3, actual: 2 },
      { name: "Скрытый тест 1", passed: false, hidden: true },
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(SECRET_RE);
    expect(JSON.stringify(res.body)).not.toContain("sum(-1, 1)");

    const { rows } = await api.db.query("select status, result from submissions where user_id = $1", [user.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("failed");
    expect(rows[0]?.result.tests).toHaveLength(2);
  });

  it("code: синтаксическая ошибка → error, бесконечный цикл → timeout; fix_bug проверяется так же", async () => {
    const user = await newUser();
    await completeLesson(user.id, ids.l1);

    const syntax = await submit(ids.code, { answer: { code: "function sum(a, b) {" } }, user.token);
    expect(syntax.body.data).toMatchObject({ status: "error", passed: false });
    expect(syntax.body.data.feedback).toMatch(/^Ошибка в коде: SyntaxError/);

    const loop = await submit(ids.code, { answer: { code: "while (true) {}" } }, user.token);
    expect(loop.body.data).toMatchObject({ status: "timeout", passed: false });

    const fix = await submit(ids.fix, { answer: { code: "function f() { return 2 }" } }, user.token);
    expect(fix.body.data).toMatchObject({ status: "passed" });

    const { rows } = await api.db.query("select status from submissions where user_id = $1 order by id", [user.id]);
    expect(rows.map((r) => r.status)).toEqual(["error", "timeout", "passed"]);
  });

  it("code: неверная форма ответа → 400 body.answer.code", async () => {
    const user = await newUser();
    await completeLesson(user.id, ids.l1);
    for (const answer of [{ index: 1 }, { code: 1 }, { code: "x".repeat(20_001) }]) {
      const res = await submit(ids.code, { answer }, user.token);
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].path).toBe("body.answer.code");
    }
  });

  it("/health отвечает, пока песочница выполняет зависший код", async () => {
    const user = await newUser();
    await completeLesson(user.id, ids.l1);
    const hung = submit(ids.code, { answer: { code: "while (true) {}" } }, user.token).then((r) => r);
    await new Promise((resolve) => setTimeout(resolve, 300));

    const start = Date.now();
    const health = await request(api.app).get("/health");
    expect(health.status).toBe(200);
    expect(Date.now() - start).toBeLessThan(1_000);
    expect((await hung).body.data.status).toBe("timeout");
  });

  it("задание закрытого урока → 403, черновика → 404, без токена → 401", async () => {
    const { token } = await newUser();
    expect((await submit(ids.code, { answer: { code: "x" } }, token)).body.error.code).toBe("LESSON_LOCKED");
    expect((await submit(ids.draftEx, { answer: { index: 0 } }, token)).status).toBe(404);
    expect((await request(api.app).post(`/exercises/${ids.choice}/submit`).send({ answer: { index: 2 } })).status).toBe(401);
  });
});

describe("задания работают под ролью codequest_app", () => {
  it("без INSERT на submissions у роли → submit падает; с правом — 200", async () => {
    const { token } = await newUser();
    await api.db.query("revoke insert on submissions from codequest_app");
    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      expect((await submit(ids.choice, { answer: { index: 2 } }, token)).status).toBe(500);
    } finally {
      spy.mockRestore();
      await api.db.query("grant insert (user_id, exercise_id, answer, status, result) on submissions to codequest_app");
    }

    expect((await submit(ids.choice, { answer: { index: 2 } }, token)).status).toBe(200);
  });
  it("без INSERT на submissions.result у роли → submit кода падает; с правом — 200", async () => {
    const user = await newUser();
    await completeLesson(user.id, ids.l1);
    await api.db.query("revoke insert (result) on submissions from codequest_app");
    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      expect((await submit(ids.fix, { answer: { code: "function f() { return 2 }" } }, user.token)).status).toBe(500);
    } finally {
      spy.mockRestore();
      await api.db.query("grant insert (result) on submissions to codequest_app");
    }

    expect((await submit(ids.fix, { answer: { code: "function f() { return 2 }" } }, user.token)).status).toBe(200);
  });
});

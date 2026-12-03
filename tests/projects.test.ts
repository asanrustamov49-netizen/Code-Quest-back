import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { achievements as achievementCatalog } from "../seeds/achievements";
import { startTestApi, type TestApi } from "./helpers/testApi";

/**
 * B9: мини-проекты. Проверка кода — настоящая песочница.
 *
 * Курс (опубликован): модуль 1 — L1 (теория), модуль 2 — L2 (choice).
 * Проекты: P1 (после модуля 1, чек-лист из 2 пунктов), P2 (после модуля 2), P3 (без модуля, со скрытым тестом).
 */

let api: TestApi;
const ids = { m1: 0, m2: 0, l1: 0, p1: 0, p2: 0, p3: 0 };

const P1_TESTS = [
  { name: "sum(1, 2) = 3", call: "sum(1, 2)", expected: 3 },
  { name: "sum(-1, 1) = 0", call: "sum(-1, 1)", expected: 0 },
];
const P1_SOLUTION = "function sum(a, b) { return a + b; }";

async function insertId(sql: string, params: unknown[]): Promise<number> {
  const { rows } = await api.db.query<{ id: number }>(`${sql} returning id`, params);
  return rows[0]!.id;
}

beforeAll(async () => {
  api = await startTestApi();

  for (const a of achievementCatalog) {
    await api.db.query("insert into achievements (code, title, description, icon, criteria) values ($1, $2, $3, $4, $5::jsonb)", [
      a.code,
      a.title,
      a.description,
      a.icon,
      JSON.stringify(a.criteria),
    ]);
  }

  const courseId = await insertId(
    "insert into courses (slug, title, description, language, level, is_published) values ('pr', 'pr', 'd', 'javascript', 'beginner', true)",
    [],
  );
  ids.m1 = await insertId("insert into modules (course_id, slug, title, position) values ($1, 'pr-m1', 'Основы', 1)", [courseId]);
  ids.m2 = await insertId("insert into modules (course_id, slug, title, position) values ($1, 'pr-m2', 'Функции', 2)", [courseId]);
  ids.l1 = await insertId("insert into lessons (module_id, slug, title, content_md, position) values ($1, 'pr-l1', 'L1', 'т', 1)", [ids.m1]);
  const l2 = await insertId("insert into lessons (module_id, slug, title, content_md, position) values ($1, 'pr-l2', 'L2', 'т', 1)", [ids.m2]);
  await api.db.query(
    `insert into exercises (lesson_id, slug, type, prompt, options, answer, position)
     values ($1, 'pr-l2-choice', 'choice', 'p', '{"choices":["a","b"]}', '{"index":0}', 1)`,
    [l2],
  );

  const project = (slug: string, moduleId: number | null, position: number, checklist: string[], tests: unknown[], xp: number) =>
    insertId(
      `insert into projects (slug, title, description, level, required_module_id, checklist, starter_code, tests, xp_reward, position)
       values ($1, $1, 'описание', 'beginner', $2, $3::jsonb, '// старт', $4::jsonb, $5, $6)`,
      [slug, moduleId, JSON.stringify(checklist), JSON.stringify(tests), xp, position],
    );
  ids.p1 = await project("pr-p1", ids.m1, 1, ["sum складывает", "Работает с отрицательными"], P1_TESTS, 50);
  ids.p2 = await project("pr-p2", ids.m2, 2, ["пункт"], P1_TESTS, 30);
  ids.p3 = await project(
    "pr-p3",
    null,
    3,
    [],
    [
      { name: "x = 1", call: "x", expected: 1 },
      { name: "SECRET_hidden", call: "x + 1", expected: 2, hidden: true },
    ],
    10,
  );
});

beforeEach(async () => {
  await api.clearUsers();
});

afterAll(async () => {
  await api?.stop();
});

let userNo = 0;
async function newUser(): Promise<{ id: string; token: string }> {
  userNo += 1;
  const res = await request(api.app)
    .post("/auth/register")
    .send({ email: `pr${userNo}@codequest.dev`, password: "password-123", name: "Проект" });
  return { id: res.body.data.user.id as string, token: res.body.data.token as string };
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const list = (token: string) => request(api.app).get("/projects").set(auth(token));
const detail = (token: string, id: number) => request(api.app).get(`/projects/${id}`).set(auth(token));
const checklist = (token: string, id: number, done: unknown) => request(api.app).patch(`/projects/${id}/checklist`).set(auth(token)).send({ done });
const complete = (token: string, id: number, code: unknown) => request(api.app).post(`/projects/${id}/complete`).set(auth(token)).send({ code });
const finishModule1 = (token: string) => request(api.app).post("/progress/lesson-complete").set(auth(token)).send({ lessonId: ids.l1 });

describe("GET /projects", () => {
  it("без токена → 401", async () => {
    expect((await request(api.app).get("/projects")).status).toBe(401);
  });

  it("статусы по пройденным модулям: проект без модуля открыт сразу", async () => {
    const user = await newUser();

    const res = await list(user.token);

    expect(res.status).toBe(200);
    expect(res.body.data.map((p: { slug: string; status: string }) => [p.slug, p.status])).toEqual([
      ["pr-p1", "locked"],
      ["pr-p2", "locked"],
      ["pr-p3", "available"],
    ]);
    expect(res.body.data[0]).toEqual({
      id: ids.p1,
      slug: "pr-p1",
      title: "pr-p1",
      description: "описание",
      level: "beginner",
      xpReward: 50,
      position: 1,
      requiredModule: { id: ids.m1, title: "Основы" },
      status: "locked",
      completedAt: null,
    });
    expect(res.body.data[2].requiredModule).toBeNull();
  });

  it("после всех уроков модуля проект открывается", async () => {
    const user = await newUser();
    expect((await finishModule1(user.token)).status).toBe(200);

    const res = await list(user.token);

    expect(res.body.data.map((p: { status: string }) => p.status)).toEqual(["available", "locked", "available"]);
  });
});

describe("GET /projects/:id", () => {
  it("детали: чек-лист, стартовый код, только открытые тесты, сдач ещё нет", async () => {
    const user = await newUser();

    const p1 = await detail(user.token, ids.p1);
    const p3 = await detail(user.token, ids.p3);

    expect(p1.status).toBe(200);
    expect(p1.body.data).toMatchObject({
      status: "locked",
      checklist: [
        { text: "sum складывает", done: false },
        { text: "Работает с отрицательными", done: false },
      ],
      starterCode: "// старт",
      tests: P1_TESTS,
      submittedCode: null,
    });
    expect(p3.body.data.tests).toEqual([{ name: "x = 1", call: "x", expected: 1 }]);
    expect(JSON.stringify(p3.body)).not.toContain("SECRET_");
  });

  it("нет проекта → 404, неверный id → 400", async () => {
    const user = await newUser();

    expect((await detail(user.token, 999999)).status).toBe(404);
    expect((await request(api.app).get("/projects/abc").set(auth(user.token))).status).toBe(400);
  });
});

describe("PATCH /projects/:id/checklist", () => {
  it("закрытый проект → 403 PROJECT_LOCKED", async () => {
    const user = await newUser();

    const res = await checklist(user.token, ids.p1, [true, false]);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("PROJECT_LOCKED");
  });

  it("длина не совпадает с чек-листом → 400 body.done; не массив boolean → 400", async () => {
    const user = await newUser();
    await finishModule1(user.token);

    const wrongLength = await checklist(user.token, ids.p1, [true]);
    const notBoolean = await checklist(user.token, ids.p1, ["да", "нет"]);

    expect(wrongLength.status).toBe(400);
    expect(wrongLength.body.error.details).toEqual([{ path: "body.done", message: expect.stringContaining("2") }]);
    expect(notBoolean.status).toBe(400);
  });

  it("сохраняет отметки и переводит проект в in_progress", async () => {
    const user = await newUser();
    await finishModule1(user.token);

    const res = await checklist(user.token, ids.p1, [true, false]);
    const again = await checklist(user.token, ids.p1, [true, true]);

    expect(res.status).toBe(200);
    expect(res.body.data.checklist.map((c: { done: boolean }) => c.done)).toEqual([true, false]);
    expect(res.body.data.status).toBe("in_progress");
    expect(again.body.data.checklist.map((c: { done: boolean }) => c.done)).toEqual([true, true]);
    expect((await list(user.token)).body.data[0].status).toBe("in_progress");
  });
});

describe("POST /projects/:id/complete", () => {
  it("закрытый проект → 403, пустой код → 400", async () => {
    const user = await newUser();

    const lockedRes = await complete(user.token, ids.p1, P1_SOLUTION);
    const empty = await complete(user.token, ids.p3, "");

    expect(lockedRes.status).toBe(403);
    expect(lockedRes.body.error.code).toBe("PROJECT_LOCKED");
    expect(empty.status).toBe(400);
  });

  it("неверный код: не завершён, XP нет, код сохранён для продолжения", async () => {
    const user = await newUser();
    await finishModule1(user.token);

    const res = await complete(user.token, ids.p1, "function sum(a, b) { return a - b; }");

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: "failed",
      passed: false,
      feedback: "Пройдено тестов: 0 из 2.",
      projectCompleted: false,
      xpAwarded: 0,
      levelUp: false,
      newAchievements: [],
    });
    expect(res.body.data.tests).toHaveLength(2);
    const after = (await detail(user.token, ids.p1)).body.data;
    expect(after).toMatchObject({ status: "in_progress", submittedCode: "function sum(a, b) { return a - b; }", completedAt: null });
  });

  it("верный код: проект завершён, XP проекта и project_done; повтор XP не даёт; неудачная сдача потом не портит портфолио", async () => {
    const user = await newUser();
    await finishModule1(user.token);
    const before = await request(api.app).get("/stats").set(auth(user.token));

    const first = await complete(user.token, ids.p1, P1_SOLUTION);

    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ status: "passed", passed: true, feedback: "Все тесты пройдены!", projectCompleted: true, xpAwarded: 50 });
    expect(first.body.data.newAchievements.map((a: { code: string }) => a.code)).toContain("project_done");
    const stats = await request(api.app).get("/stats").set(auth(user.token));
    expect(stats.body.data.xp).toBe(before.body.data.xp + 50);
    expect(stats.body.data.streakCurrent).toBe(1);

    const again = await complete(user.token, ids.p1, P1_SOLUTION);
    expect(again.body.data).toMatchObject({ passed: true, projectCompleted: false, xpAwarded: 0, newAchievements: [] });

    const broken = await complete(user.token, ids.p1, "function sum() {}");
    expect(broken.body.data).toMatchObject({ passed: false, projectCompleted: false });

    const after = (await detail(user.token, ids.p1)).body.data;
    expect(after.status).toBe("completed");
    expect(after.submittedCode).toBe(P1_SOLUTION);
    expect(after.completedAt).toEqual(expect.any(String));
    const achievements = await request(api.app).get("/achievements").set(auth(user.token));
    expect(achievements.body.data.find((a: { code: string }) => a.code === "project_done").earned).toBe(true);
  });

  it("скрытые тесты проверяются, но не раскрываются", async () => {
    const user = await newUser();

    const res = await complete(user.token, ids.p3, "const x = 1;");

    expect(res.body.data.passed).toBe(true);
    expect(res.body.data.tests[1]).toEqual({ name: "Скрытый тест 1", passed: true, hidden: true });
    expect(JSON.stringify(res.body)).not.toContain("SECRET_");
  });

  it("проекты одного пользователя не видны другому", async () => {
    const a = await newUser();
    const b = await newUser();
    await complete(a.token, ids.p3, "const x = 1;");

    const seenByB = (await detail(b.token, ids.p3)).body.data;

    expect(seenByB).toMatchObject({ status: "available", submittedCode: null, completedAt: null });
  });
});

import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestApi, type TestApi } from "./helpers/testApi";

/**
 * B9: Code Arena — задачи вне уроков, без AI-подсказок, разбор после решения или 3 попыток.
 * Маркер SECRET_ стоит в эталоне, разборе и скрытом тесте: до разбора он не должен попасть в ответы.
 */

let api: TestApi;
const ids = { lessonExercise: 0, a1: 0, a2: 0 };

const A1_SOLUTION = "function double(x) { return x * 2; } // SECRET_solution";
const A1_TESTS = [
  { name: "double(2) = 4", call: "double(2)", expected: 4 },
  { name: "SECRET_hidden double(-3)", call: "double(-3)", expected: -6, hidden: true },
];

async function insertId(sql: string, params: unknown[]): Promise<number> {
  const { rows } = await api.db.query<{ id: number }>(`${sql} returning id`, params);
  return rows[0]!.id;
}

beforeAll(async () => {
  api = await startTestApi();

  const courseId = await insertId(
    "insert into courses (slug, title, description, language, level, is_published) values ('ar', 'ar', 'd', 'javascript', 'beginner', true)",
    [],
  );
  const moduleId = await insertId("insert into modules (course_id, slug, title, position) values ($1, 'ar-m', 'M', 1)", [courseId]);
  const lessonId = await insertId("insert into lessons (module_id, slug, title, content_md, position) values ($1, 'ar-l', 'L', 'т', 1)", [moduleId]);
  ids.lessonExercise = await insertId(
    `insert into exercises (lesson_id, slug, type, prompt, options, answer, position)
     values ($1, 'ar-lesson-choice', 'choice', 'p', '{"choices":["a","b"]}', '{"index":0}', 1)`,
    [lessonId],
  );

  const arena = (slug: string, position: number, answer: unknown, tests: unknown, xp: number) =>
    insertId(
      `insert into exercises (lesson_id, slug, type, prompt, starter_code, answer, tests, xp_reward, position, arena)
       values (null, $1, 'code', 'Напишите функцию', 'function double(x) {}', $2::jsonb, $3::jsonb, $4, $5, true)`,
      [slug, JSON.stringify(answer), JSON.stringify(tests), xp, position],
    );
  ids.a2 = await arena("ar-a2", 2, { solution: "const y = 2;", explanation: "y" }, [{ name: "y = 2", call: "y", expected: 2 }], 10);
  ids.a1 = await arena("ar-a1", 1, { solution: A1_SOLUTION, explanation: "Умножаем на 2. SECRET_explanation" }, A1_TESTS, 10);
});

beforeEach(async () => {
  await api.clearUsers();
});

afterAll(async () => {
  await api?.stop();
});

let userNo = 0;
async function newUser(): Promise<string> {
  userNo += 1;
  const res = await request(api.app)
    .post("/auth/register")
    .send({ email: `ar${userNo}@codequest.dev`, password: "password-123", name: "Арена" });
  return res.body.data.token as string;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const arenaList = (token: string) => request(api.app).get("/arena").set(auth(token));
const submit = (token: string, id: number, code: string) =>
  request(api.app).post(`/exercises/${id}/submit`).set(auth(token)).send({ answer: { code } });
const review = (token: string, id: number) => request(api.app).get(`/exercises/${id}/review`).set(auth(token));

describe("GET /arena", () => {
  it("без токена → 401", async () => {
    expect((await request(api.app).get("/arena")).status).toBe(401);
  });

  it("только задачи Arena по position, без урока, без ответа и скрытых тестов", async () => {
    const token = await newUser();

    const res = await arenaList(token);

    expect(res.status).toBe(200);
    expect(res.body.data.map((t: { id: number }) => t.id)).toEqual([ids.a1, ids.a2]);
    expect(res.body.data[0]).toEqual({
      id: ids.a1,
      lessonId: null,
      slug: "ar-a1",
      type: "code",
      position: 1,
      xpReward: 10,
      prompt: "Напишите функцию",
      starterCode: "function double(x) {}",
      choices: null,
      tests: [{ name: "double(2) = 4", call: "double(2)", expected: 4 }],
      solved: false,
      attempts: 0,
      reviewAvailable: false,
    });
    expect(JSON.stringify(res.body)).not.toContain("SECRET_");
  });
});

describe("задача Arena в общих эндпоинтах", () => {
  it("GET /exercises/:id отдаёт задачу без урока; submit не завершает урок и даёт XP ×1,5", async () => {
    const token = await newUser();

    const one = await request(api.app).get(`/exercises/${ids.a1}`).set(auth(token));
    const res = await submit(token, ids.a1, "function double(x) { return x + x; }");

    expect(one.status).toBe(200);
    expect(one.body.data.lessonId).toBeNull();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "passed", passed: true, lessonCompleted: false, xpAwarded: 15 });
    expect(JSON.stringify([one.body, res.body])).not.toContain("SECRET_");
    const after = (await arenaList(token)).body.data[0];
    expect(after).toMatchObject({ solved: true, attempts: 1, reviewAvailable: true });
  });

  it("AI-наставник в Arena недоступен → 403 MENTOR_DISABLED", async () => {
    const token = await newUser();

    const res = await request(api.app).post("/mentor/hint").set(auth(token)).send({ exerciseId: ids.a1 });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("MENTOR_DISABLED");
  });
});

describe("GET /exercises/:id/review", () => {
  it("до решения и до 3 попыток → 403 REVIEW_LOCKED, без утечки эталона", async () => {
    const token = await newUser();
    await submit(token, ids.a1, "function double(x) { return x; }");

    const res = await review(token, ids.a1);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("REVIEW_LOCKED");
    expect(JSON.stringify(res.body)).not.toContain("SECRET_");
  });

  it("после 3 неверных попыток разбор открывается: эталон, объяснение, все тесты со скрытыми", async () => {
    const token = await newUser();
    for (let i = 0; i < 3; i++) await submit(token, ids.a1, "function double(x) { return x; }");

    const res = await review(token, ids.a1);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      exerciseId: ids.a1,
      solution: A1_SOLUTION,
      explanation: "Умножаем на 2. SECRET_explanation",
      tests: [
        { name: "double(2) = 4", call: "double(2)", expected: 4, hidden: false },
        { name: "SECRET_hidden double(-3)", call: "double(-3)", expected: -6, hidden: true },
      ],
    });
    expect((await arenaList(token)).body.data[0]).toMatchObject({ solved: false, attempts: 3, reviewAvailable: true });
  });

  it("попытки другого пользователя не открывают разбор", async () => {
    const a = await newUser();
    const b = await newUser();
    await submit(a, ids.a1, "function double(x) { return x * 2; }");

    expect((await review(a, ids.a1)).status).toBe(200);
    expect((await review(b, ids.a1)).status).toBe(403);
  });

  it("у задания урока разбора нет, неизвестное задание → 404", async () => {
    const token = await newUser();

    const lessonExercise = await review(token, ids.lessonExercise);

    expect(lessonExercise.status).toBe(404);
    expect(lessonExercise.body.error.code).toBe("NOT_FOUND");
    expect((await review(token, 999999)).status).toBe(404);
  });
});

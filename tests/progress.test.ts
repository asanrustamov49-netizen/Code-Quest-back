import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "../src/plugins/logger";
import { startTestApi, type TestApi } from "./helpers/testApi";

/**
 * B5: автозавершение урока в submit, GET /progress, POST /progress/lesson-complete.
 *
 * Курс A (опубликован):
 *   модуль 1: L1 (choice + fill_blank), L2 (только теория), L3 (choice)
 *   модуль 2: L4 (code)
 * Курс B (опубликован): B1 (choice). Курс «Черновик» (не опубликован): D1 (теория).
 */
let api: TestApi;

const ids = { courseA: 0, courseB: 0, draft: 0, l1: 0, l2: 0, l3: 0, l4: 0, b1: 0, d1: 0, choice1: 0, fill1: 0, choice3: 0, code4: 0, choiceB: 0 };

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
  const mod = (courseId: number, slug: string, position: number) =>
    insertId("insert into modules (course_id, slug, title, position) values ($1, $2, $2, $3)", [courseId, slug, position]);
  const lesson = (moduleId: number, slug: string, position: number) =>
    insertId("insert into lessons (module_id, slug, title, content_md, position) values ($1, $2, $2, 'теория', $3)", [
      moduleId,
      slug,
      position,
    ]);
  const exercise = (lessonId: number, slug: string, type: string, answer: unknown, extra: { options?: unknown; starter?: string } = {}) =>
    insertId(
      `insert into exercises (lesson_id, slug, type, prompt, starter_code, options, answer, position)
       values ($1, $2, $3, 'p', $4, $5::jsonb, $6::jsonb, 1)`,
      [lessonId, slug, type, extra.starter ?? null, extra.options ? JSON.stringify(extra.options) : null, JSON.stringify(answer)],
    );

  ids.courseA = await course("pr-a", true);
  ids.courseB = await course("pr-b", true);
  ids.draft = await course("pr-draft", false);
  const m1 = await mod(ids.courseA, "pr-a-m1", 1);
  const m2 = await mod(ids.courseA, "pr-a-m2", 2);
  ids.l1 = await lesson(m1, "pr-l1", 1);
  ids.l2 = await lesson(m1, "pr-l2", 2);
  ids.l3 = await lesson(m1, "pr-l3", 3);
  ids.l4 = await lesson(m2, "pr-l4", 1);
  ids.choice1 = await exercise(ids.l1, "pr-l1-choice", "choice", { index: 1 }, { options: { choices: ["a", "b"] } });
  ids.fill1 = await exercise(ids.l1, "pr-l1-fill", "fill_blank", { values: ["let"] }, { starter: "___ x = 1;" });
  ids.choice3 = await exercise(ids.l3, "pr-l3-choice", "choice", { index: 0 }, { options: { choices: ["a", "b"] } });
  ids.code4 = await exercise(ids.l4, "pr-l4-code", "code", { solution: "const x = 1;" }, { starter: "" });
  await api.db.query("update exercises set tests = $2::jsonb where id = $1", [
    ids.code4,
    JSON.stringify([{ name: "x = 1", call: "x", expected: 1 }]),
  ]);
  ids.b1 = await lesson(await mod(ids.courseB, "pr-b-m1", 1), "pr-b1", 1);
  ids.choiceB = await exercise(ids.b1, "pr-b1-choice", "choice", { index: 0 }, { options: { choices: ["a"] } });
  ids.d1 = await lesson(await mod(ids.draft, "pr-d-m1", 1), "pr-d1", 1);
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
    .send({ email: `pr${userCounter}@codequest.dev`, password: "progress-pass-1", name: "Ученик" });
  expect(res.status).toBe(201);
  return { id: res.body.data.user.id as string, token: res.body.data.token as string };
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

function submit(token: string, exerciseId: number, answer: unknown) {
  return request(api.app).post(`/exercises/${exerciseId}/submit`).set(auth(token)).send({ answer });
}

function getProgress(token: string, query = "") {
  return request(api.app).get(`/progress${query}`).set(auth(token));
}

function completeLesson(token: string, body: unknown) {
  return request(api.app).post("/progress/lesson-complete").set(auth(token)).send(body as object);
}

async function progressRow(userId: string, lessonId: number) {
  const { rows } = await api.db.query<{ status: string; completed_at: Date | null }>(
    "select status, completed_at from user_progress where user_id = $1 and lesson_id = $2",
    [userId, lessonId],
  );
  return rows[0];
}

/** Решает L1 целиком. */
async function solveL1(token: string) {
  await submit(token, ids.choice1, { index: 1 });
  return submit(token, ids.fill1, { values: ["let"] });
}

describe("автозавершение урока в submit", () => {
  it("урок завершается, когда решены все задания; lessonCompleted — только на завершающей попытке", async () => {
    const user = await newUser();

    const first = await submit(user.token, ids.choice1, { index: 1 });
    expect(first.body.data).toMatchObject({ status: "passed", lessonCompleted: false });
    expect((await progressRow(user.id, ids.l1))?.status).toBe("in_progress");

    const last = await submit(user.token, ids.fill1, { values: ["let"] });
    expect(last.body.data).toMatchObject({ status: "passed", lessonCompleted: true });
    const row = await progressRow(user.id, ids.l1);
    expect(row?.status).toBe("completed");
    expect(row?.completed_at).toBeInstanceOf(Date);

    const again = await submit(user.token, ids.choice1, { index: 1 });
    expect(again.body.data.lessonCompleted).toBe(false);
  });

  it("неверная попытка начинает урок, но не завершает; после завершения — не откатывает", async () => {
    const user = await newUser();

    const failed = await submit(user.token, ids.choice1, { index: 0 });
    expect(failed.body.data).toMatchObject({ status: "failed", lessonCompleted: false });
    expect((await progressRow(user.id, ids.l1))?.status).toBe("in_progress");

    await solveL1(user.token);
    const completedAt = (await progressRow(user.id, ids.l1))?.completed_at;

    await submit(user.token, ids.fill1, { values: ["var"] });
    const row = await progressRow(user.id, ids.l1);
    expect(row?.status).toBe("completed");
    expect(row?.completed_at).toEqual(completedAt);
  });

  it("после завершения L1 открывается L2 (карта курса)", async () => {
    const user = await newUser();
    await solveL1(user.token);

    const res = await request(api.app).get(`/courses/${ids.courseA}`).set(auth(user.token));
    const statuses = res.body.data.modules.flatMap((m: { lessons: { id: number; status: string }[] }) => m.lessons);
    expect(statuses.map((l: { status: string }) => l.status)).toEqual(["completed", "current", "locked", "locked"]);
  });

  it("решения другого пользователя не завершают урок", async () => {
    const a = await newUser();
    const b = await newUser();
    await submit(b.token, ids.choice1, { index: 1 });

    const res = await submit(a.token, ids.fill1, { values: ["let"] });
    expect(res.body.data.lessonCompleted).toBe(false);
    expect((await progressRow(a.id, ids.l1))?.status).toBe("in_progress");
  });
});

describe("GET /progress", () => {
  it("401 без токена", async () => {
    expect((await request(api.app).get("/progress")).status).toBe(401);
  });

  it("новый пользователь: первый опубликованный курс, 0 %, следующий — первый урок", async () => {
    const { token } = await newUser();
    const res = await getProgress(token);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ courseId: ids.courseA, percent: 0, completedLessons: [], lastLessonId: null, nextLessonId: ids.l1 });
  });

  it("после L1: завершён L1, последний — L1, следующий — L2; percent как в GET /courses", async () => {
    const { token } = await newUser();
    await solveL1(token);

    const res = await getProgress(token);
    expect(res.body.data).toEqual({ courseId: ids.courseA, percent: 25, completedLessons: [ids.l1], lastLessonId: ids.l1, nextLessonId: ids.l2 });

    const courses = await request(api.app).get("/courses").set(auth(token));
    const a = courses.body.data.find((c: { id: number }) => c.id === ids.courseA);
    expect(a.progressPercent).toBe(res.body.data.percent);
  });

  it("lastLessonId — последний начатый урок", async () => {
    const { token } = await newUser();
    await solveL1(token);
    await completeLesson(token, { lessonId: ids.l2 });
    await submit(token, ids.choice3, { index: 1 });

    const res = await getProgress(token);
    expect(res.body.data).toMatchObject({ completedLessons: [ids.l1, ids.l2], lastLessonId: ids.l3, nextLessonId: ids.l3 });
  });

  it("?courseId выбирает курс; черновик и несуществующий → 404, кривой → 400", async () => {
    const { token } = await newUser();
    await submit(token, ids.choiceB, { index: 0 });

    const b = await getProgress(token, `?courseId=${ids.courseB}`);
    expect(b.body.data).toEqual({ courseId: ids.courseB, percent: 100, completedLessons: [ids.b1], lastLessonId: ids.b1, nextLessonId: null });
    expect((await getProgress(token, `?courseId=${ids.draft}`)).status).toBe(404);
    expect((await getProgress(token, "?courseId=999999")).status).toBe(404);
    const bad = await getProgress(token, "?courseId=abc");
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe("query.courseId");
  });
});

describe("POST /progress/lesson-complete", () => {
  it("урок без заданий: 200 и следующий урок; повторный вызов — тот же ответ, но без XP", async () => {
    const user = await newUser();
    await solveL1(user.token);

    const res = await completeLesson(user.token, { lessonId: ids.l2 });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ lessonId: ids.l2, status: "completed", nextLessonId: ids.l3, xpAwarded: 10, levelUp: false, newAchievements: [] });
    const completedAt = (await progressRow(user.id, ids.l2))?.completed_at;
    expect(completedAt).toBeInstanceOf(Date);

    const again = await completeLesson(user.token, { lessonId: ids.l2 });
    expect(again.status).toBe(200);
    expect(again.body.data).toEqual({ ...res.body.data, xpAwarded: 0 });
    expect((await progressRow(user.id, ids.l2))?.completed_at).toEqual(completedAt);
  });

  it("урок с заданиями → 409 LESSON_HAS_EXERCISES, закрытый → 403, черновик → 404", async () => {
    const user = await newUser();

    const withExercises = await completeLesson(user.token, { lessonId: ids.l1 });
    expect(withExercises.status).toBe(409);
    expect(withExercises.body.error.code).toBe("LESSON_HAS_EXERCISES");
    expect(await progressRow(user.id, ids.l1)).toBeUndefined();

    const locked = await completeLesson(user.token, { lessonId: ids.l2 });
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe("LESSON_LOCKED");
    expect((await completeLesson(user.token, { lessonId: ids.d1 })).status).toBe(404);
  });

  it("тело без целого lessonId → 400", async () => {
    const { token } = await newUser();
    for (const body of [{}, { lessonId: "5" }, { lessonId: 0 }, { lessonId: 1.5 }]) {
      const res = await completeLesson(token, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.details[0].path).toBe("body.lessonId");
    }
  });

  it("401 без токена", async () => {
    expect((await request(api.app).post("/progress/lesson-complete").send({ lessonId: ids.l2 })).status).toBe(401);
  });
});

describe("урок с кодом (B6)", () => {
  it("неверный код не завершает урок, верный — завершает; курс пройден", async () => {
    const { token } = await newUser();
    await solveL1(token);
    await completeLesson(token, { lessonId: ids.l2 });
    await submit(token, ids.choice3, { index: 0 });

    const wrong = await submit(token, ids.code4, { code: "const x = 2;" });
    expect(wrong.body.data).toMatchObject({ status: "failed", lessonCompleted: false });
    expect((await getProgress(token)).body.data).toMatchObject({ percent: 75, nextLessonId: ids.l4 });

    const right = await submit(token, ids.code4, { code: "const x = 1;" });
    expect(right.body.data).toMatchObject({ status: "passed", lessonCompleted: true });
    expect((await getProgress(token)).body.data).toMatchObject({ percent: 100, nextLessonId: null });
  });
});

describe("прогресс работает под ролью codequest_app", () => {
  it("без UPDATE на user_progress у роли → завершающий submit падает и попытка откатывается", async () => {
    const user = await newUser();
    await submit(user.token, ids.choice1, { index: 1 });

    await api.db.query("revoke update on user_progress from codequest_app");
    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      expect((await submit(user.token, ids.fill1, { values: ["let"] })).status).toBe(500);
    } finally {
      spy.mockRestore();
      await api.db.query("grant update (status, completed_at) on user_progress to codequest_app");
    }

    const { rows } = await api.db.query("select count(*)::int as n from submissions where user_id = $1", [user.id]);
    expect(rows[0]?.n).toBe(1);
    expect((await submit(user.token, ids.fill1, { values: ["let"] })).body.data.lessonCompleted).toBe(true);
  });
});

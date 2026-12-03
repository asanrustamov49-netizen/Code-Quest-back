import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "../src/plugins/logger";
import { startTestApi, type TestApi } from "./helpers/testApi";

/**
 * B3: GET /courses и GET /courses/:id — карта прогресса.
 * Контент — собственная маленькая фикстура (не seed), чтобы явно проверить границу модулей,
 * prerequisite и неопубликованный курс. Прогресс пишется владельцем напрямую: эндпоинт
 * завершения урока появится в B5.
 *
 * Курс «Фикстура» (опубликован):
 *   модуль 1 (position 1): L1 (pos 1), L2 (pos 2)
 *   модуль 2 (position 2): L3 (pos 1), L4 (pos 2, prerequisite = L1)
 * Курс «Черновик» — не опубликован, 1 модуль, 1 урок.
 * Курс «Пустой» — опубликован, без модулей.
 */
let api: TestApi;

const ids = { course: 0, draft: 0, empty: 0, m1: 0, m2: 0, l1: 0, l2: 0, l3: 0, l4: 0 };

async function insertId(sql: string, params: unknown[]): Promise<number> {
  const { rows } = await api.db.query<{ id: number }>(`${sql} returning id`, params);
  return rows[0]!.id;
}

beforeAll(async () => {
  api = await startTestApi();

  const course = (slug: string, title: string, published: boolean) =>
    insertId(
      "insert into courses (slug, title, description, language, level, is_published) values ($1, $2, 'Описание', 'javascript', 'beginner', $3)",
      [slug, title, published],
    );
  const mod = (courseId: number, slug: string, position: number) =>
    insertId("insert into modules (course_id, slug, title, description, position) values ($1, $2, $3, 'О модуле', $4)", [
      courseId,
      slug,
      `Модуль ${slug}`,
      position,
    ]);
  const lesson = (moduleId: number, slug: string, position: number, prerequisite: number | null = null) =>
    insertId(
      "insert into lessons (module_id, slug, title, content_md, position, prerequisite_lesson_id, xp_reward) values ($1, $2, $3, '# секрет', $4, $5, 15)",
      [moduleId, slug, `Урок ${slug}`, position, prerequisite],
    );

  ids.course = await course("fixture", "Фикстура", true);
  ids.draft = await course("draft", "Черновик", false);
  ids.empty = await course("empty", "Пустой", true);
  // Модуль 2 вставляем раньше модуля 1, урок 2 раньше урока 1: порядок обязан идти по position, а не по id.
  ids.m2 = await mod(ids.course, "fx-m2", 2);
  ids.m1 = await mod(ids.course, "fx-m1", 1);
  ids.l2 = await lesson(ids.m1, "fx-l2", 2);
  ids.l1 = await lesson(ids.m1, "fx-l1", 1);
  ids.l3 = await lesson(ids.m2, "fx-l3", 1);
  ids.l4 = await lesson(ids.m2, "fx-l4", 2, ids.l1);
  const draftModule = await mod(ids.draft, "draft-m1", 1);
  await lesson(draftModule, "draft-l1", 1);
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
    .send({ email: `course${userCounter}@codequest.dev`, password: "course-pass-123", name: "Ученик" });
  expect(res.status).toBe(201);
  return { id: res.body.data.user.id as string, token: res.body.data.token as string };
}

async function progress(userId: string, lessonId: number, status: "completed" | "in_progress" = "completed") {
  await api.db.query(
    "insert into user_progress (user_id, lesson_id, status, completed_at) values ($1, $2, $3, case when $3 = 'completed' then now() end)",
    [userId, lessonId, status],
  );
}

function get(path: string, token?: string) {
  const req = request(api.app).get(path);
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
}

async function statuses(token: string, courseId = ids.course): Promise<Record<string, string>> {
  const res = await get(`/courses/${courseId}`, token);
  expect(res.status).toBe(200);
  const result: Record<string, string> = {};
  for (const m of res.body.data.modules) for (const l of m.lessons) result[l.slug] = l.status;
  return result;
}

describe("GET /courses", () => {
  it("401 без токена", async () => {
    const res = await get("/courses");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("только опубликованные курсы по id, с прогрессом 0 у нового пользователя", async () => {
    const { token } = await newUser();
    const res = await get("/courses", token);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      {
        id: ids.course,
        slug: "fixture",
        title: "Фикстура",
        description: "Описание",
        language: "javascript",
        level: "beginner",
        lessonsCount: 4,
        completedLessons: 0,
        progressPercent: 0,
      },
      {
        id: ids.empty,
        slug: "empty",
        title: "Пустой",
        description: "Описание",
        language: "javascript",
        level: "beginner",
        lessonsCount: 0,
        completedLessons: 0,
        progressPercent: 0,
      },
    ]);
  });

  it("progressPercent считает только completed и округляется до целого", async () => {
    const user = await newUser();
    await progress(user.id, ids.l1);
    await progress(user.id, ids.l2, "in_progress");

    const res = await get("/courses", user.token);
    const course = res.body.data.find((c: { id: number }) => c.id === ids.course);
    expect(course).toMatchObject({ lessonsCount: 4, completedLessons: 1, progressPercent: 25 });

    await api.db.query("update user_progress set status = 'completed' where user_id = $1", [user.id]);
    await progress(user.id, ids.l4);
    const after = await get("/courses", user.token);
    const updated = after.body.data.find((c: { id: number }) => c.id === ids.course);
    expect(updated).toMatchObject({ completedLessons: 3, progressPercent: 75 });
  });

  it("прогресс другого пользователя не влияет", async () => {
    const a = await newUser();
    const b = await newUser();
    await progress(b.id, ids.l1);
    await progress(b.id, ids.l2);

    const res = await get("/courses", a.token);
    expect(res.body.data[0]).toMatchObject({ completedLessons: 0, progressPercent: 0 });
  });
});

describe("GET /courses/:id", () => {
  it("401 без токена", async () => {
    expect((await get(`/courses/${ids.course}`)).status).toBe(401);
  });

  it("структура: модули и уроки по position, без текста урока", async () => {
    const { token } = await newUser();
    const res = await get(`/courses/${ids.course}`, token);

    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data).toMatchObject({ id: ids.course, slug: "fixture", lessonsCount: 4, completedLessons: 0, progressPercent: 0 });
    expect(data.modules.map((m: { slug: string }) => m.slug)).toEqual(["fx-m1", "fx-m2"]);
    expect(data.modules[0]).toEqual({
      id: ids.m1,
      slug: "fx-m1",
      title: "Модуль fx-m1",
      description: "О модуле",
      position: 1,
      lessons: [
        { id: ids.l1, slug: "fx-l1", title: "Урок fx-l1", position: 1, xpReward: 15, status: "current" },
        { id: ids.l2, slug: "fx-l2", title: "Урок fx-l2", position: 2, xpReward: 15, status: "locked" },
      ],
    });
    expect(JSON.stringify(res.body)).not.toMatch(/content|секрет|exercise|answer/i);
  });

  it("новый пользователь: первый урок current, остальные locked", async () => {
    const { token } = await newUser();
    expect(await statuses(token)).toEqual({ "fx-l1": "current", "fx-l2": "locked", "fx-l3": "locked", "fx-l4": "locked" });
  });

  it("после прохождения 1-го урока current — 2-й и урок с prerequisite = 1-й", async () => {
    const user = await newUser();
    await progress(user.id, ids.l1);

    expect(await statuses(user.token)).toEqual({
      "fx-l1": "completed",
      "fx-l2": "current",
      "fx-l3": "locked",
      "fx-l4": "current",
    });
  });

  it("первый урок модуля 2 открывается после последнего урока модуля 1", async () => {
    const user = await newUser();
    await progress(user.id, ids.l1);
    await progress(user.id, ids.l2);

    expect(await statuses(user.token)).toMatchObject({ "fx-l2": "completed", "fx-l3": "current" });
  });

  it("урок с prerequisite не зависит от предыдущего по position", async () => {
    const user = await newUser();
    // L3 (предыдущий для L4 по порядку) пройден, а prerequisite L1 — нет.
    await progress(user.id, ids.l3);

    expect(await statuses(user.token)).toEqual({
      "fx-l1": "current",
      "fx-l2": "locked",
      "fx-l3": "completed",
      "fx-l4": "locked",
    });
  });

  it("in_progress не открывает следующий урок", async () => {
    const user = await newUser();
    await progress(user.id, ids.l1, "in_progress");

    expect(await statuses(user.token)).toMatchObject({ "fx-l1": "current", "fx-l2": "locked" });
  });

  it("прогресс другого пользователя не открывает уроки", async () => {
    const a = await newUser();
    const b = await newUser();
    await progress(b.id, ids.l1);

    expect(await statuses(a.token)).toMatchObject({ "fx-l1": "current", "fx-l2": "locked", "fx-l4": "locked" });
  });

  it("курс без модулей → пустой список модулей", async () => {
    const { token } = await newUser();
    const res = await get(`/courses/${ids.empty}`, token);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ modules: [], lessonsCount: 0, progressPercent: 0 });
  });

  it("неопубликованный и несуществующий курс → 404 NOT_FOUND", async () => {
    const { token } = await newUser();
    for (const id of [ids.draft, 999999]) {
      const res = await get(`/courses/${id}`, token);
      expect(res.status, String(id)).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    }
  });

  it("id не целое положительное → 400 VALIDATION_ERROR", async () => {
    const { token } = await newUser();
    for (const id of ["abc", "0", "-1", "1.5", "99999999999"]) {
      const res = await get(`/courses/${id}`, token);
      expect(res.status, id).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      expect(res.body.error.details[0].path).toBe("params.id");
    }
  });
});

describe("курсы работают под ролью codequest_app", () => {
  it("без SELECT на user_progress у роли → GET /courses падает; с правом — 200", async () => {
    const { token } = await newUser();
    await api.db.query("revoke select on user_progress from codequest_app");
    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      expect((await get("/courses", token)).status).toBe(500);
      expect((await get(`/courses/${ids.course}`, token)).status).toBe(500);
    } finally {
      spy.mockRestore();
      await api.db.query("grant select (user_id, lesson_id, status) on user_progress to codequest_app");
    }

    expect((await get("/courses", token)).status).toBe(200);
  });
});

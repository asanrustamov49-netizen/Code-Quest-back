import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN_USER_EMAIL, DEMO_USER_EMAIL, seedAdminUser, seedDemoUser } from "../seeds/demo-user";
import { startTestApi, type TestApi } from "./helpers/testApi";

/**
 * Миграция 012 и /admin/*: роль admin проверяется сервером (сервис + SECURITY DEFINER-функции),
 * роль нельзя выдать себе через API, черновик курса не виден студенту.
 */
let api: TestApi;
let published = 0;
let draft = 0;
let userCounter = 0;

beforeAll(async () => {
  api = await startTestApi();
  const course = async (slug: string, isPublished: boolean) => {
    const { rows } = await api.db.query<{ id: number }>(
      "insert into courses (slug, title, description, language, level, is_published) values ($1, $2, 'Описание', 'javascript', 'beginner', $3) returning id",
      [slug, `Курс ${slug}`, isPublished],
    );
    return rows[0]!.id;
  };
  published = await course("admin-pub", true);
  draft = await course("admin-draft", false);
  const mod = await api.db.query<{ id: number }>(
    "insert into modules (course_id, slug, title, description, position) values ($1, 'admin-m1', 'Модуль', 'О модуле', 1) returning id",
    [published],
  );
  await api.db.query(
    "insert into lessons (module_id, slug, title, content_md, position, xp_reward) values ($1, 'admin-l1', 'Урок', '# текст', 1, 10)",
    [mod.rows[0]!.id],
  );
});

beforeEach(async () => {
  await api.clearUsers();
  await api.db.query("update courses set is_published = (id = $1) where id in ($1, $2)", [published, draft]);
});

afterAll(async () => {
  await api?.stop();
});

async function register(): Promise<{ id: string; token: string }> {
  userCounter += 1;
  const res = await request(api.app)
    .post("/auth/register")
    .send({ email: `admin-test${userCounter}@codequest.dev`, password: "admin-test-pass-1", name: "Ученик" });
  expect(res.status).toBe(201);
  return { id: res.body.data.user.id as string, token: res.body.data.token as string };
}

async function admin(): Promise<string> {
  await seedAdminUser(api.db, "admin-password-1", 4);
  const res = await request(api.app).post("/auth/login").send({ email: ADMIN_USER_EMAIL, password: "admin-password-1" });
  expect(res.status).toBe(200);
  return res.body.data.token as string;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe("роль admin", () => {
  it("новый пользователь — student; /auth/me отдаёт роль", async () => {
    const student = await register();
    const me = await request(api.app).get("/auth/me").set(auth(student.token));
    expect(me.body.data.user.role).toBe("student");

    const token = await admin();
    const adminMe = await request(api.app).get("/auth/me").set(auth(token));
    expect(adminMe.body.data.user.role).toBe("admin");
  });

  it("роль нельзя задать при регистрации и сменить через PATCH /auth/me", async () => {
    userCounter += 1;
    const reg = await request(api.app)
      .post("/auth/register")
      .send({ email: `sneaky${userCounter}@codequest.dev`, password: "admin-test-pass-1", name: "Хитрый", role: "admin" });
    const token = reg.body.data?.token as string | undefined;
    if (token) {
      await request(api.app).patch("/auth/me").set(auth(token)).send({ role: "admin" });
      const me = await request(api.app).get("/auth/me").set(auth(token));
      expect(me.body.data.user.role).toBe("student");
    } else {
      expect(reg.status).toBe(400);
    }
  });

  it("у codequest_app нет прав менять роль напрямую", async () => {
    const student = await register();
    await expect(
      api.db.withUserContext(student.id, (client) => client.query("update users set role = 'admin' where id = $1", [student.id])),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("seedAdminUser идемпотентен, demo-аккаунт остаётся student", async () => {
    expect(await seedAdminUser(api.db, "admin-password-1", 4)).toBe("created");
    expect(await seedAdminUser(api.db, "admin-password-1", 4)).toBe("unchanged");
    await seedDemoUser(api.db, "demo-password-1", 4);
    const { rows } = await api.db.query<{ email: string; role: string }>("select email, role from users order by email");
    expect(rows).toEqual([
      { email: ADMIN_USER_EMAIL, role: "admin" },
      { email: DEMO_USER_EMAIL, role: "student" },
    ]);
  });
});

describe("/admin/*", () => {
  it("без токена — 401, студент — 403 FORBIDDEN на каждом эндпоинте", async () => {
    expect((await request(api.app).get("/admin/overview")).status).toBe(401);
    const student = await register();
    for (const req of [
      request(api.app).get("/admin/overview"),
      request(api.app).get("/admin/users"),
      request(api.app).get("/admin/courses"),
      request(api.app).patch(`/admin/courses/${published}`).send({ published: false }),
    ]) {
      const res = await req.set(auth(student.token));
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    }
    const { rows } = await api.db.query<{ is_published: boolean }>("select is_published from courses where id = $1", [published]);
    expect(rows[0]!.is_published).toBe(true);
  });

  it("функции БД сами отказывают не-администратору (второй уровень)", async () => {
    const student = await register();
    for (const sql of ["select * from admin_overview()", "select * from admin_list_users(10, 0)", `select admin_set_course_published(${published}, false)`]) {
      await expect(api.db.withUserContext(student.id, (client) => client.query(sql))).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("сводка и список пользователей", async () => {
    await register();
    const token = await admin();

    const overview = await request(api.app).get("/admin/overview").set(auth(token));
    expect(overview.status).toBe(200);
    expect(overview.body.data.users).toMatchObject({ total: 2, admins: 1, newLast7Days: 2 });
    expect(overview.body.data.courses.drafts).toBeGreaterThanOrEqual(1);

    const users = await request(api.app).get("/admin/users?limit=1").set(auth(token));
    expect(users.status).toBe(200);
    expect(users.body.data).toHaveLength(1);
    expect(users.body.meta).toEqual({ total: 2, limit: 1, offset: 0 });
    expect(Object.keys(users.body.data[0]).sort()).toEqual(["createdAt", "email", "id", "lastActiveDate", "level", "name", "role", "xp"]);

    const beyond = await request(api.app).get("/admin/users?offset=50").set(auth(token));
    expect(beyond.body).toMatchObject({ data: [], meta: { total: 2 } });

    expect((await request(api.app).get("/admin/users?limit=500").set(auth(token))).status).toBe(400);
  });

  it("курсы: черновик виден админу, снятие с публикации прячет курс от студента", async () => {
    const token = await admin();
    const student = await register();

    const list = await request(api.app).get("/admin/courses").set(auth(token));
    const byId = new Map((list.body.data as { id: number; status: string; modules: number; lessons: number }[]).map((c) => [c.id, c]));
    expect(byId.get(published)).toMatchObject({ status: "published", modules: 1, lessons: 1 });
    expect(byId.get(draft)).toMatchObject({ status: "draft" });

    const off = await request(api.app).patch(`/admin/courses/${published}`).set(auth(token)).send({ published: false });
    expect(off.status).toBe(200);
    expect(off.body.data).toMatchObject({ id: published, status: "draft" });
    expect((await request(api.app).get(`/courses/${published}`).set(auth(student.token))).status).toBe(404);

    const on = await request(api.app).patch(`/admin/courses/${draft}`).set(auth(token)).send({ published: true });
    expect(on.body.data.status).toBe("published");
    expect((await request(api.app).get(`/courses/${draft}`).set(auth(student.token))).status).toBe(200);

    const missing = await request(api.app).patch("/admin/courses/999999").set(auth(token)).send({ published: true });
    expect(missing.status).toBe(404);
    const bad = await request(api.app).patch(`/admin/courses/${draft}`).set(auth(token)).send({ published: "yes" });
    expect(bad.status).toBe(400);
  });
});

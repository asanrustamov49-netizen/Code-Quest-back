import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate, resetDatabase, startTestDatabase, type TestDatabase } from "./helpers/testDatabase";

const ALL_MIGRATIONS = ["001_init", "002_security_indexes", "003_app_role_rls", "004_courses_progress_read", "005_submissions_insert", "006_progress_write", "007_submissions_result", "008_gamification", "009_hint_usage_insert", "010_projects_arena", "011_i18n", "012_admin_role"];

const EXPECTED_TABLES = [
  "achievements",
  "courses",
  "exercises",
  "hint_usage",
  "lessons",
  "modules",
  "pgmigrations",
  "projects",
  "submissions",
  "user_achievements",
  "user_profiles",
  "user_progress",
  "user_projects",
  "user_stats",
  "users",
  "xp_events",
];

let testDb: TestDatabase;
let client: Client;

async function listTables(): Promise<string[]> {
  const result = await client.query<{ table_name: string }>(
    "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
  );
  return result.rows.map((row) => row.table_name);
}

beforeAll(async () => {
  testDb = await startTestDatabase();
});

beforeEach(async () => {
  await client?.end();
  await resetDatabase(testDb.url);
  client = new Client({ connectionString: testDb.url });
  await client.connect();
});

afterAll(async () => {
  await client?.end();
  await testDb?.stop();
});

describe("миграции", () => {
  it("на чистой базе создают все таблицы схемы", async () => {
    const applied = await migrate(testDb.url, "up");

    expect(applied).toEqual(ALL_MIGRATIONS);
    expect(await listTables()).toEqual(EXPECTED_TABLES);
  });

  it("повторный запуск ничего не применяет и не меняет данные", async () => {
    await migrate(testDb.url, "up");
    await client.query(
      "insert into courses (slug, title, description, language, level) values ('c', 'C', 'd', 'javascript', 'beginner')",
    );

    const secondRun = await migrate(testDb.url, "up");

    expect(secondRun).toEqual([]);
    expect(await listTables()).toEqual(EXPECTED_TABLES);
    const courses = await client.query("select slug from courses");
    expect(courses.rows).toEqual([{ slug: "c" }]);
  });

  it("откат всех миграций (down) удаляет таблицы, после чего up снова работает", async () => {
    await migrate(testDb.url, "up");

    expect(await migrate(testDb.url, "down")).toEqual([...ALL_MIGRATIONS].reverse());
    expect(await listTables()).toEqual(["pgmigrations"]);

    expect(await migrate(testDb.url, "up")).toEqual(ALL_MIGRATIONS);
    expect(await listTables()).toEqual(EXPECTED_TABLES);
  });
});

describe("ограничения схемы", () => {
  beforeEach(async () => {
    await migrate(testDb.url, "up");
  });

  async function insertUser(email: string) {
    return client.query("insert into users (email, password_hash, name) values ($1, 'hash', 'Тест') returning id", [
      email,
    ]);
  }

  it("users: id генерируется (uuid), email уникален", async () => {
    const { rows } = await insertUser("demo@codequest.dev");

    expect(rows[0].id).toMatch(/^[0-9a-f-]{36}$/);
    await expect(insertUser("demo@codequest.dev")).rejects.toMatchObject({ code: "23505" });
  });

  it("users: email в верхнем регистре или пустой отклоняется", async () => {
    await expect(insertUser("Demo@CodeQuest.dev")).rejects.toMatchObject({ code: "23514" });
    await expect(insertUser("")).rejects.toMatchObject({ code: "23514" });
  });

  it("exercises: неизвестный тип задания отклоняется", async () => {
    await client.query(
      "insert into courses (id, slug, title, description, language, level) values (1, 'c', 'C', 'd', 'javascript', 'beginner')",
    );
    await client.query("insert into modules (id, course_id, slug, title, position) values (1, 1, 'm', 'M', 1)");
    await client.query(
      "insert into lessons (id, module_id, slug, title, content_md, position) values (1, 1, 'l', 'L', 'text', 1)",
    );

    await expect(
      client.query(
        "insert into exercises (lesson_id, slug, type, prompt, answer, position) values (1, 'e', 'essay', 'p', '{}', 1)",
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("удаление курса каскадно удаляет модули, уроки и задания", async () => {
    await client.query(
      "insert into courses (id, slug, title, description, language, level) values (1, 'c', 'C', 'd', 'javascript', 'beginner')",
    );
    await client.query("insert into modules (id, course_id, slug, title, position) values (1, 1, 'm', 'M', 1)");
    await client.query(
      "insert into lessons (id, module_id, slug, title, content_md, position) values (1, 1, 'l', 'L', 'text', 1)",
    );
    await client.query(
      "insert into exercises (lesson_id, slug, type, prompt, answer, position) values (1, 'e', 'choice', 'p', '{}', 1)",
    );

    await client.query("delete from courses where id = 1");

    const counts = await client.query(
      "select (select count(*) from modules)::int m, (select count(*) from lessons)::int l, (select count(*) from exercises)::int e",
    );
    expect(counts.rows[0]).toEqual({ m: 0, l: 0, e: 0 });
  });

  it("удаление пользователя каскадно удаляет его профиль и статистику", async () => {
    const { rows } = await insertUser("cascade@codequest.dev");
    const userId = rows[0].id;
    await client.query("insert into user_profiles (user_id) values ($1)", [userId]);
    await client.query("insert into user_stats (user_id) values ($1)", [userId]);

    await client.query("delete from users where id = $1", [userId]);

    const counts = await client.query(
      "select (select count(*) from user_profiles)::int p, (select count(*) from user_stats)::int s",
    );
    expect(counts.rows[0]).toEqual({ p: 0, s: 0 });
  });

  it("user_stats: значения по умолчанию — 0 XP, 1 уровень", async () => {
    const { rows } = await insertUser("stats@codequest.dev");
    await client.query("insert into user_stats (user_id) values ($1)", [rows[0].id]);

    const stats = await client.query("select xp, level, streak_current from user_stats");
    expect(stats.rows[0]).toEqual({ xp: 0, level: 1, streak_current: 0 });
  });
});

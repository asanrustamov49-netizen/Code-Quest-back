import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { APP_DB_ROLE, createDb, type Db } from "../src/plugins/db";
import { completeLessonIfSolved, startLesson } from "../src/services/progress.service";
import { applyReward } from "../src/services/gamification.service";
import { migrate, resetDatabase, startTestDatabase, type TestDatabase } from "./helpers/testDatabase";

/**
 * Миграция 003: роль приложения codequest_app, права и RLS-политики.
 * API работает под этой ролью: db.withUserContext переключает роль на время транзакции.
 */
const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const CONTENT_TABLES = ["courses", "modules", "lessons", "exercises", "achievements", "projects"];
/** Таблицы, к которым у роли нет доступа (с B9 — только журнал миграций). */
const CLOSED_TABLES = ["pgmigrations"];

let testDb: TestDatabase;
let db: Db;

beforeAll(async () => {
  testDb = await startTestDatabase();
  await resetDatabase(testDb.url);
  await migrate(testDb.url, "up");
  db = createDb(testDb.url, { max: 1 });
});

beforeEach(async () => {
  await db.query("delete from users");
  await db.query(
    `insert into users (id, email, password_hash, name) values
       ($1, 'a@codequest.dev', '$2a$04$hashA', 'A'), ($2, 'b@codequest.dev', '$2a$04$hashB', 'B')`,
    [USER_A, USER_B],
  );
  await db.query("insert into user_profiles (user_id) values ($1), ($2)", [USER_A, USER_B]);
  await db.query("insert into user_stats (user_id) values ($1), ($2)", [USER_A, USER_B]);
});

afterAll(async () => {
  await db?.close();
  await testDb?.stop();
});

async function privilege(sql: string): Promise<boolean> {
  const { rows } = await db.query<{ ok: boolean }>(`select ${sql} as ok`);
  return rows[0]!.ok;
}

describe("роль codequest_app", () => {
  it("без входа и без опасных атрибутов", async () => {
    const { rows } = await db.query(
      `select rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication
         from pg_roles where rolname = $1`,
      [APP_DB_ROLE],
    );

    expect(rows).toEqual([
      { rolcanlogin: false, rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false },
    ]);
  });

  it("не владеет ни одной таблицей и не может создавать объекты в public", async () => {
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_class where relowner = (select oid from pg_roles where rolname = $1)",
      [APP_DB_ROLE],
    );

    expect(rows[0]!.n).toBe(0);
    expect(await privilege(`has_schema_privilege('${APP_DB_ROLE}', 'public', 'CREATE')`)).toBe(false);
  });

  it("контент — только чтение", async () => {
    for (const table of CONTENT_TABLES) {
      expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', '${table}', 'SELECT')`), table).toBe(true);
      for (const p of ["INSERT", "UPDATE", "DELETE", "TRUNCATE"]) {
        expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', '${table}', '${p}')`), `${table} ${p}`).toBe(false);
      }
    }
  });

  it("users: password_hash не читается, менять можно только name, удалять нельзя", async () => {
    const column = (col: string, p: string) => privilege(`has_column_privilege('${APP_DB_ROLE}', 'users', '${col}', '${p}')`);

    for (const col of ["id", "email", "name", "created_at"]) expect(await column(col, "SELECT"), col).toBe(true);
    expect(await column("password_hash", "SELECT")).toBe(false);
    expect(await column("name", "UPDATE")).toBe(true);
    for (const col of ["id", "email", "password_hash", "created_at"]) expect(await column(col, "UPDATE"), col).toBe(false);
    expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', 'users', 'DELETE')`)).toBe(false);
  });

  it("user_profiles / user_stats: нельзя переназначить user_id и удалять строки", async () => {
    expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_profiles', 'user_id', 'UPDATE')`)).toBe(false);
    expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_stats', 'user_id', 'UPDATE')`)).toBe(false);
    expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', 'user_profiles', 'DELETE')`)).toBe(false);
    expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', 'user_stats', 'DELETE')`)).toBe(false);
  });

  it("user_progress (миграции 004, 006): чтение, запись статуса; attempts и удаление — нет", async () => {
    const column = (col: string, p: string) => privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_progress', '${col}', '${p}')`);

    for (const col of ["user_id", "lesson_id", "status", "started_at", "completed_at"]) expect(await column(col, "SELECT"), col).toBe(true);
    expect(await column("attempts", "SELECT")).toBe(false);
    for (const col of ["user_id", "lesson_id", "status", "completed_at"]) expect(await column(col, "INSERT"), col).toBe(true);
    for (const col of ["attempts", "started_at"]) expect(await column(col, "INSERT"), col).toBe(false);
    for (const col of ["status", "completed_at"]) expect(await column(col, "UPDATE"), col).toBe(true);
    for (const col of ["user_id", "lesson_id", "attempts", "started_at"]) expect(await column(col, "UPDATE"), col).toBe(false);
    for (const p of ["DELETE", "TRUNCATE"]) {
      expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', 'user_progress', '${p}')`), p).toBe(false);
    }
  });

  it("submissions (миграции 005–007): INSERT попытки с result, чтение только user_id, exercise_id, status", async () => {
    const column = (col: string, p: string) => privilege(`has_column_privilege('${APP_DB_ROLE}', 'submissions', '${col}', '${p}')`);

    for (const col of ["user_id", "exercise_id", "answer", "status", "result"]) expect(await column(col, "INSERT"), col).toBe(true);
    for (const col of ["id", "used_hint", "created_at"]) expect(await column(col, "INSERT"), col).toBe(false);
    for (const col of ["user_id", "exercise_id", "status"]) expect(await column(col, "SELECT"), col).toBe(true);
    for (const col of ["id", "answer", "result", "used_hint", "created_at"]) expect(await column(col, "SELECT"), col).toBe(false);
    for (const col of ["id", "user_id", "exercise_id", "answer", "status", "result", "used_hint", "created_at"]) {
      expect(await column(col, "UPDATE"), col).toBe(false);
    }
    expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', 'submissions', 'DELETE')`)).toBe(false);
  });

  it("геймификация (миграция 008): user_stats, xp_events, user_achievements, hint_usage", async () => {
    const column = (table: string, col: string, p: string) => privilege(`has_column_privilege('${APP_DB_ROLE}', '${table}', '${col}', '${p}')`);
    const table = (name: string, p: string) => privilege(`has_table_privilege('${APP_DB_ROLE}', '${name}', '${p}')`);

    for (const col of ["xp", "level", "streak_current", "streak_best", "last_active_date", "updated_at"]) {
      expect(await column("user_stats", col, "UPDATE"), col).toBe(true);
    }

    for (const col of ["user_id", "amount", "reason", "exercise_id", "lesson_id", "project_id", "without_hint", "day"]) {
      expect(await column("xp_events", col, "SELECT"), col).toBe(true);
      expect(await column("xp_events", col, "INSERT"), col).toBe(true);
    }
    expect(await column("xp_events", "created_at", "INSERT")).toBe(true);
    expect(await column("xp_events", "id", "INSERT")).toBe(false);
    for (const p of ["UPDATE", "DELETE", "TRUNCATE"]) expect(await table("xp_events", p), `xp_events ${p}`).toBe(false);

    for (const col of ["user_id", "achievement_id", "earned_at"]) {
      expect(await column("user_achievements", col, "SELECT"), col).toBe(true);
      expect(await column("user_achievements", col, "INSERT"), col).toBe(true);
    }
    for (const p of ["UPDATE", "DELETE", "TRUNCATE"]) expect(await table("user_achievements", p), `user_achievements ${p}`).toBe(false);

    for (const col of ["user_id", "exercise_id"]) {
      expect(await column("hint_usage", col, "SELECT"), col).toBe(true);
      expect(await column("hint_usage", col, "INSERT"), col).toBe(true); // миграция 009
    }
    for (const col of ["id", "created_at"]) {
      expect(await column("hint_usage", col, "SELECT"), col).toBe(false);
      expect(await column("hint_usage", col, "INSERT"), col).toBe(false);
    }
    for (const p of ["UPDATE", "DELETE"]) expect(await table("hint_usage", p), `hint_usage ${p}`).toBe(false);
  });

  it("проекты (миграция 010): user_projects — только нужные колонки, без DELETE", async () => {
    const column = (col: string, p: string) => privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_projects', '${col}', '${p}')`);

    for (const col of ["user_id", "project_id", "status", "checklist_state", "submitted_code", "completed_at"]) {
      expect(await column(col, "SELECT"), col).toBe(true);
      expect(await column(col, "INSERT"), col).toBe(true);
    }
    for (const col of ["status", "checklist_state", "submitted_code", "completed_at"]) expect(await column(col, "UPDATE"), col).toBe(true);
    for (const col of ["user_id", "project_id"]) expect(await column(col, "UPDATE"), col).toBe(false);
    expect(await column("result_url", "SELECT")).toBe(false);
    expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', 'user_projects', 'DELETE')`)).toBe(false);
  });

  it("user_projects: свою строку можно создать и изменить, чужую — нет и не видно", async () => {
    await db.query("insert into projects (id, slug, title, description, level, position) values (1, 'p', 'P', 'd', 'beginner', 1) on conflict do nothing");
    try {
      await db.query("insert into user_projects (user_id, project_id, status) values ($1, 1, 'in_progress')", [USER_B]);
      const own = await db.withUserContext(USER_A, async (client) => {
        await client.query("insert into user_projects (user_id, project_id, status) values ($1, 1, 'in_progress')", [USER_A]);
        const updated = await client.query("update user_projects set status = 'completed', submitted_code = 'x' where project_id = 1");
        const visible = await client.query("select user_id from user_projects");
        return { updated: updated.rowCount, visible: visible.rows };
      });

      expect(own).toEqual({ updated: 1, visible: [{ user_id: USER_A }] });
      await expect(
        db.withUserContext(USER_A, (client) => client.query("insert into user_projects (user_id, project_id, status) values ($1, 1, 'in_progress')", [USER_B])),
      ).rejects.toMatchObject({ code: "42501" });
      const b = await db.query("select status from user_projects where user_id = $1", [USER_B]);
      expect(b.rows).toEqual([{ status: "in_progress" }]);
    } finally {
      await db.query("delete from projects where id = 1");
    }
  });

  it("задание без урока допустимо только для Arena (миграция 010)", async () => {
    await expect(
      db.query("insert into exercises (lesson_id, slug, type, prompt, answer, position) values (null, 'x', 'code', 'p', '{}', 1)"),
    ).rejects.toMatchObject({ code: "23514" });
    await db.query("insert into exercises (lesson_id, slug, type, prompt, answer, position, arena) values (null, 'arena-x', 'code', 'p', '{}', 1, true)");
    await db.query("delete from exercises where slug = 'arena-x'");
  });

  it("к остальным таблицам и pgmigrations доступа нет", async () => {
    for (const table of CLOSED_TABLES) {
      expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', '${table}', 'SELECT,INSERT,UPDATE,DELETE')`), table).toBe(false);
    }
  });

  it("все политики RLS — только для codequest_app", async () => {
    const { rows } = await db.query<{ roles: string[] }>("select roles::text[] as roles from pg_policies where schemaname = 'public'");

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.roles).toEqual([APP_DB_ROLE]);
  });
});

describe("политики под ролью приложения (db.withUserContext)", () => {
  it("пользователь видит только свою строку users, свой профиль и статистику", async () => {
    const seen = await db.withUserContext(USER_A, async (client) => ({
      users: (await client.query("select id from users")).rows,
      profiles: (await client.query("select user_id from user_profiles")).rows,
      stats: (await client.query("select user_id from user_stats")).rows,
    }));

    expect(seen).toEqual({ users: [{ id: USER_A }], profiles: [{ user_id: USER_A }], stats: [{ user_id: USER_A }] });
  });

  it("без пользователя (null) не видно ни одного пользователя, но контент читается", async () => {
    await db.query(
      "insert into courses (slug, title, description, language, level) values ('c', 'C', 'd', 'javascript', 'beginner')",
    );
    try {
      const seen = await db.withUserContext(null, async (client) => ({
        users: (await client.query("select count(*)::int as n from users")).rows[0].n,
        courses: (await client.query("select count(*)::int as n from courses")).rows[0].n,
      }));

      expect(seen).toEqual({ users: 0, courses: 1 });
    } finally {
      await db.query("delete from courses");
    }
  });

  it("изменить чужие данные нельзя: UPDATE не находит строку", async () => {
    const updated = await db.withUserContext(USER_A, async (client) => {
      const users = await client.query("update users set name = 'взлом' where id = $1", [USER_B]);
      const profiles = await client.query("update user_profiles set daily_goal_xp = 999 where user_id = $1", [USER_B]);
      return [users.rowCount, profiles.rowCount];
    });

    expect(updated).toEqual([0, 0]);
    const { rows } = await db.query("select name from users where id = $1", [USER_B]);
    expect(rows).toEqual([{ name: "B" }]);
  });

  it("вставить строку от имени другого пользователя нельзя (42501)", async () => {
    await db.query("delete from user_stats where user_id = $1", [USER_B]);

    await expect(
      db.withUserContext(USER_A, (client) => client.query("insert into user_stats (user_id) values ($1)", [USER_B])),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      db.withUserContext(USER_A, (client) =>
        client.query("insert into users (id, email, password_hash, name) values ($1, 'c@codequest.dev', 'h', 'C')", [USER_B]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("user_progress: видно только свой прогресс, без пользователя — ничего, чужое не записать", async () => {
    await db.query("insert into courses (id, slug, title, description, language, level) values (1, 'c', 'C', 'd', 'javascript', 'beginner')");
    await db.query("insert into modules (id, course_id, slug, title, position) values (1, 1, 'm', 'M', 1)");
    await db.query("insert into lessons (id, module_id, slug, title, content_md, position) values (1, 1, 'l', 'L', 'x', 1)");
    await db.query("insert into user_progress (user_id, lesson_id, status) values ($1, 1, 'completed'), ($2, 1, 'completed')", [
      USER_A,
      USER_B,
    ]);
    try {
      const own = await db.withUserContext(USER_A, (client) => client.query("select user_id, lesson_id, status from user_progress"));
      const none = await db.withUserContext(null, (client) => client.query("select user_id from user_progress"));

      expect(own.rows).toEqual([{ user_id: USER_A, lesson_id: 1, status: "completed" }]);
      expect(none.rows).toEqual([]);
      await expect(
        db.withUserContext(USER_A, (client) =>
          client.query("insert into user_progress (user_id, lesson_id, status) values ($1, 1, 'in_progress')", [USER_B]),
        ),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await db.query("delete from courses");
    }
  });

  it("user_progress (006): upsert начала урока и завершение работают под ролью; чужую строку не изменить", async () => {
    await db.query("insert into courses (id, slug, title, description, language, level) values (1, 'c', 'C', 'd', 'javascript', 'beginner')");
    await db.query("insert into modules (id, course_id, slug, title, position) values (1, 1, 'm', 'M', 1)");
    await db.query("insert into lessons (id, module_id, slug, title, content_md, position) values (1, 1, 'l', 'L', 'x', 1)");
    await db.query(
      `insert into exercises (id, lesson_id, slug, type, prompt, answer, position) values (1, 1, 'e', 'choice', 'p', '{"index":0}', 1)`,
    );
    await db.query("insert into user_progress (user_id, lesson_id, status) values ($1, 1, 'in_progress')", [USER_B]);
    try {
      const completed = await db.withUserContext(USER_A, async (client) => {
        await startLesson(client, USER_A, 1);
        await startLesson(client, USER_A, 1);
        await client.query("insert into submissions (user_id, exercise_id, answer, status) values ($1, 1, '{}', 'passed')", [USER_A]);
        const first = await completeLessonIfSolved(client, USER_A, 1);
        const again = await completeLessonIfSolved(client, USER_A, 1);
        const foreign = await client.query("update user_progress set status = 'completed' where user_id = $1", [USER_B]);
        return { first, again, foreign: foreign.rowCount };
      });

      expect(completed).toEqual({ first: true, again: false, foreign: 0 });
      const { rows } = await db.query("select user_id, status from user_progress order by status");
      expect(rows).toEqual([
        { user_id: USER_A, status: "completed" },
        { user_id: USER_B, status: "in_progress" },
      ]);
    } finally {
      await db.query("delete from courses");
    }
  });

  it("геймификация (008): начисление XP и достижений под ролью; чужое не записать и не изменить", async () => {
    await db.query("insert into courses (id, slug, title, description, language, level) values (1, 'c', 'C', 'd', 'javascript', 'beginner')");
    await db.query("insert into modules (id, course_id, slug, title, position) values (1, 1, 'm', 'M', 1)");
    await db.query("insert into lessons (id, module_id, slug, title, content_md, position) values (1, 1, 'l', 'L', 'x', 1)");
    await db.query(
      `insert into exercises (id, lesson_id, slug, type, prompt, answer, position) values (1, 1, 'e', 'choice', 'p', '{"index":0}', 1)`,
    );
    await db.query(
      "insert into achievements (code, title, description, icon, criteria) values ('first_lesson', 't', 'd', 'i', '{\"type\":\"lessons_completed\",\"count\":1}')",
    );
    await db.query("insert into hint_usage (user_id, exercise_id) values ($1, 1)", [USER_B]);
    try {
      // 009: свою подсказку записать можно, от имени другого — 42501
      await db.withUserContext(USER_B, (client) => client.query("insert into hint_usage (user_id, exercise_id) values ($1, 1)", [USER_B]));
      await expect(
        db.withUserContext(USER_A, (client) => client.query("insert into hint_usage (user_id, exercise_id) values ($1, 1)", [USER_B])),
      ).rejects.toMatchObject({ code: "42501" });
      const result = await db.withUserContext(USER_A, async (client) => {
        await startLesson(client, USER_A, 1);
        await client.query("insert into submissions (user_id, exercise_id, answer, status) values ($1, 1, '{}', 'passed')", [USER_A]);
        await completeLessonIfSolved(client, USER_A, 1);
        const now = new Date("2026-12-03T06:00:00Z");
        const reward = await applyReward(client, USER_A, now, { exercise: { id: 1, xpReward: 5 }, lesson: { id: 1, xpReward: 10 }, activity: true, locale: "ru" });
        const again = await applyReward(client, USER_A, now, { exercise: { id: 1, xpReward: 5 }, activity: true, locale: "ru" });
        const foreignStats = await client.query("update user_stats set xp = 999 where user_id = $1", [USER_B]);
        const visibleHints = await client.query("select user_id from hint_usage");
        return { reward, again, foreignStats: foreignStats.rowCount, visibleHints: visibleHints.rowCount };
      });

      expect(result).toEqual({
        reward: { xpAwarded: 8 + 10, levelUp: false, newAchievements: [{ code: "first_lesson", title: "t", description: "d", icon: "i" }] },
        again: { xpAwarded: 0, levelUp: false, newAchievements: [] },
        foreignStats: 0,
        visibleHints: 0, // подсказка USER_B не видна и не снимает бонус USER_A
      });
      const stats = await db.query("select user_id, xp from user_stats order by xp");
      expect(stats.rows).toEqual([
        { user_id: USER_B, xp: 0 },
        { user_id: USER_A, xp: 18 },
      ]);

      const foreign = (sql: string) => db.withUserContext(USER_A, (client) => client.query(sql, [USER_B]));
      await expect(foreign("insert into xp_events (user_id, amount, reason, lesson_id, day) values ($1, 1, 'lesson', 1, '2026-12-03')")).rejects.toMatchObject({
        code: "42501",
      });
      await expect(
        foreign("insert into user_achievements (user_id, achievement_id) select $1, id from achievements"),
      ).rejects.toMatchObject({ code: "42501" });
      const seenByB = await db.withUserContext(USER_B, async (client) => ({
        xp: (await client.query("select amount from xp_events")).rowCount,
        achievements: (await client.query("select achievement_id from user_achievements")).rowCount,
      }));
      expect(seenByB).toEqual({ xp: 0, achievements: 0 });
    } finally {
      await db.query("delete from courses");
      await db.query("delete from achievements");
    }
  });

  it("submissions: своя попытка записывается, от имени другого пользователя — 42501", async () => {
    await db.query("insert into courses (id, slug, title, description, language, level) values (1, 'c', 'C', 'd', 'javascript', 'beginner')");
    await db.query("insert into modules (id, course_id, slug, title, position) values (1, 1, 'm', 'M', 1)");
    await db.query("insert into lessons (id, module_id, slug, title, content_md, position) values (1, 1, 'l', 'L', 'x', 1)");
    await db.query(
      `insert into exercises (id, lesson_id, slug, type, prompt, answer, position) values (1, 1, 'e', 'choice', 'p', '{"index":0}', 1)`,
    );
    const insert = (userId: string) =>
      db.withUserContext(USER_A, (client) =>
        client.query("insert into submissions (user_id, exercise_id, answer, status) values ($1, 1, $2::jsonb, 'passed')", [
          userId,
          JSON.stringify({ index: 0 }),
        ]),
      );
    try {
      await insert(USER_A);
      await expect(insert(USER_B)).rejects.toMatchObject({ code: "42501" });
      const { rows } = await db.query("select user_id from submissions");
      expect(rows).toEqual([{ user_id: USER_A }]);
    } finally {
      await db.query("delete from courses");
    }
  });

  it.each([
    ["password_hash", "select password_hash from users"],
    ["закрытая таблица", "select * from user_projects"],
    ["закрытые колонки hint_usage", "select created_at from hint_usage"],
    ["изменение журнала XP", "delete from xp_events"],
    ["ответ в чужой попытке", "select answer from submissions"],
    ["журнал миграций", "select * from pgmigrations"],
    ["DDL", "create table hack (id int)"],
    ["изменение контента", "delete from courses"],
    ["удаление пользователя", "delete from users"],
  ])("запрещено: %s → 42501", async (_case, sql) => {
    await expect(db.withUserContext(USER_A, (client) => client.query(sql))).rejects.toMatchObject({ code: "42501" });
  });

  it("auth_user_by_email отдаёт пользователя с хешем без пользовательского контекста", async () => {
    const rows = await db.withUserContext(null, async (client) =>
      (await client.query("select id, email, name, password_hash from auth_user_by_email($1)", ["b@codequest.dev"])).rows,
    );

    expect(rows).toEqual([{ id: USER_B, email: "b@codequest.dev", name: "B", password_hash: "$2a$04$hashB" }]);
  });

  it("auth_user_by_email: неизвестный email → пусто", async () => {
    const rows = await db.withUserContext(null, async (client) => (await client.query("select * from auth_user_by_email('nobody@codequest.dev')")).rows);

    expect(rows).toEqual([]);
  });
});

describe("откат миграций 012–003", () => {
  it("down 012: роль, админ-функции и право на users.role убираются", async () => {
    await migrate(testDb.url, "down", 1);
    try {
      const column = await db.query("select 1 from information_schema.columns where table_name = 'users' and column_name = 'role'");
      const fns = await db.query("select 1 from pg_proc where proname in ('is_app_admin', 'admin_overview', 'admin_list_users', 'admin_set_course_published')");

      expect([column.rowCount, fns.rowCount]).toEqual([0, 0]);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_profiles', 'locale', 'UPDATE')`)).toBe(true);
    } finally {
      await migrate(testDb.url, "up");
    }
  });

  it("down 012–011: переводы контента и смена языка профиля убираются", async () => {
    await migrate(testDb.url, "down", 2);
    try {
      const columns = await db.query("select table_name from information_schema.columns where column_name = 'translations'");
      const check = await db.query("select 1 from pg_constraint where conname = 'user_profiles_locale_check'");

      expect([columns.rowCount, check.rowCount]).toEqual([0, 0]);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_profiles', 'locale', 'UPDATE')`)).toBe(false);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_projects', 'status', 'SELECT')`)).toBe(true);
    } finally {
      await migrate(testDb.url, "up");
    }
  });

  it("down 010: права на user_projects, submitted_code и задачи без урока убираются", async () => {
    await migrate(testDb.url, "down", 3);
    try {
      const policies = await db.query("select 1 from pg_policies where tablename = 'user_projects'");
      const column = await db.query("select 1 from information_schema.columns where table_name = 'user_projects' and column_name = 'submitted_code'");
      const nullable = await db.query<{ is_nullable: string }>(
        "select is_nullable from information_schema.columns where table_name = 'exercises' and column_name = 'lesson_id'",
      );

      expect([policies.rowCount, column.rowCount]).toEqual([0, 0]);
      expect(nullable.rows[0]?.is_nullable).toBe("NO");
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_projects', 'status', 'SELECT')`)).toBe(false);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'hint_usage', 'user_id', 'INSERT')`)).toBe(true);
    } finally {
      await migrate(testDb.url, "up");
    }
  });

  it("down 010–009: запись hint_usage убирается, чтение (008) остаётся", async () => {
    await migrate(testDb.url, "down", 4);
    try {
      const policies = await db.query<{ policyname: string }>("select policyname from pg_policies where tablename = 'hint_usage'");

      expect(policies.rows).toEqual([{ policyname: "self_select" }]);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'hint_usage', 'user_id', 'INSERT')`)).toBe(false);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'hint_usage', 'user_id', 'SELECT')`)).toBe(true);
    } finally {
      await migrate(testDb.url, "up");
    }
  });

  it("down 010–008: журнал XP удаляется, права на статистику, достижения и подсказки отзываются", async () => {
    await migrate(testDb.url, "down", 5);
    try {
      const xpEvents = await db.query("select 1 from pg_class where relname = 'xp_events'");
      const policies = await db.query(
        "select 1 from pg_policies where tablename in ('user_achievements', 'hint_usage') or (tablename = 'user_stats' and policyname = 'self_update')",
      );

      expect([xpEvents.rowCount, policies.rowCount]).toEqual([0, 0]);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_stats', 'xp', 'UPDATE')`)).toBe(false);
      expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', 'user_stats', 'SELECT')`)).toBe(true);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_achievements', 'user_id', 'SELECT')`)).toBe(false);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'hint_usage', 'user_id', 'SELECT')`)).toBe(false);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'submissions', 'result', 'INSERT')`)).toBe(true);
    } finally {
      await migrate(testDb.url, "up");
    }
  });

  it("down 010–007: запись result убирается, остальная запись попытки остаётся", async () => {
    await migrate(testDb.url, "down", 6);
    try {
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'submissions', 'result', 'INSERT')`)).toBe(false);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'submissions', 'answer', 'INSERT')`)).toBe(true);
    } finally {
      await migrate(testDb.url, "up");
    }
  });

  it("down 010–006: запись прогресса и чтение попыток убираются, права 004 и 005 остаются", async () => {
    await migrate(testDb.url, "down", 7);
    try {
      const policies = await db.query<{ tablename: string; policyname: string }>(
        "select tablename, policyname from pg_policies where tablename in ('user_progress', 'submissions') order by 1, 2",
      );

      expect(policies.rows).toEqual([
        { tablename: "submissions", policyname: "self_insert" },
        { tablename: "user_progress", policyname: "self_select" },
      ]);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_progress', 'status', 'UPDATE')`)).toBe(false);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_progress', 'completed_at', 'SELECT')`)).toBe(false);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'submissions', 'status', 'SELECT')`)).toBe(false);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_progress', 'status', 'SELECT')`)).toBe(true);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'submissions', 'status', 'INSERT')`)).toBe(true);
    } finally {
      await migrate(testDb.url, "up");
    }
  });

  it("down 010–005: политика и права на submissions удаляются, user_progress остаётся", async () => {
    await migrate(testDb.url, "down", 8);
    try {
      const policies = await db.query("select 1 from pg_policies where tablename = 'submissions'");

      expect(policies.rowCount).toBe(0);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'submissions', 'user_id', 'INSERT')`)).toBe(false);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_progress', 'user_id', 'SELECT')`)).toBe(true);
    } finally {
      await migrate(testDb.url, "up");
    }
  });

  it("down 010–004: политика и права на user_progress удаляются, права 003 остаются", async () => {
    await migrate(testDb.url, "down", 9);
    try {
      const policies = await db.query("select 1 from pg_policies where tablename = 'user_progress'");

      expect(policies.rowCount).toBe(0);
      expect(await privilege(`has_column_privilege('${APP_DB_ROLE}', 'user_progress', 'user_id', 'SELECT')`)).toBe(false);
      expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', 'user_stats', 'SELECT')`)).toBe(true);
    } finally {
      await migrate(testDb.url, "up");
    }
  });

  it("down 010–003 убирает политики, права и функцию, но оставляет роль; up возвращает всё", async () => {
    await migrate(testDb.url, "down", 10);
    try {
      const policies = await db.query("select 1 from pg_policies where schemaname = 'public'");
      const grants = await db.query("select 1 from information_schema.role_table_grants where grantee = $1", [APP_DB_ROLE]);
      const columnGrants = await db.query("select 1 from information_schema.column_privileges where grantee = $1", [APP_DB_ROLE]);
      const fn = await db.query("select 1 from pg_proc where proname = 'auth_user_by_email'");
      const role = await db.query("select 1 from pg_roles where rolname = $1", [APP_DB_ROLE]);

      expect([policies.rowCount, grants.rowCount, columnGrants.rowCount, fn.rowCount, role.rowCount]).toEqual([0, 0, 0, 0, 1]);
    } finally {
      await migrate(testDb.url, "up");
    }

    expect(await privilege(`has_table_privilege('${APP_DB_ROLE}', 'courses', 'SELECT')`)).toBe(true);
  });
});

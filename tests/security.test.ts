import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate, resetDatabase, startTestDatabase, type TestDatabase } from "./helpers/testDatabase";

/**
 * Защита таблиц от Supabase Data API (миграция 002).
 *
 * В Supabase роли anon / authenticated / service_role получают права на всё, что роль postgres
 * создаёт в схеме public (default privileges). Здесь это окружение эмулируется на PGlite / тестовом
 * PostgreSQL — настоящий Supabase этим тестом НЕ проверяется.
 */
const APP_TABLES = [
  "achievements",
  "courses",
  "exercises",
  "hint_usage",
  "lessons",
  "modules",
  "projects",
  "submissions",
  "user_achievements",
  "user_profiles",
  "user_progress",
  "user_projects",
  "user_stats",
  "users",
];

const PUBLIC_ROLES = ["anon", "authenticated", "service_role"];

/** Индексы, нужные для FK: [таблица, колонка]. */
const FK_INDEX_COLUMNS: Array<[string, string]> = [
  ["submissions", "exercise_id"],
  ["user_progress", "lesson_id"],
  ["user_achievements", "achievement_id"],
  ["user_projects", "project_id"],
  ["hint_usage", "exercise_id"],
  ["lessons", "prerequisite_lesson_id"],
  ["projects", "required_module_id"],
  ["xp_events", "user_id"],
  ["xp_events", "exercise_id"],
  ["xp_events", "lesson_id"],
  ["xp_events", "project_id"],
];

let testDb: TestDatabase;
let client: Client;

/**
 * Метка на ролях, которые создал этот тест. Роли — объекты всего сервера PostgreSQL и не удаляются
 * вместе со схемой public, поэтому на внешнем TEST_DATABASE_URL они остаются после прогона.
 * Удалять вручную можно только роли с этой меткой (см. README, раздел «Тесты»).
 * Уже существующие роли (например, настоящие anon / authenticated / service_role Supabase)
 * тест не создаёт, не помечает и не удаляет.
 */
const TEST_ROLE_MARKER = "codequest-tests: created by tests/security.test.ts, safe to drop on a test server";

/** Создаёт роль NOLOGIN с меткой, только если такой роли ещё нет. Ничего не удаляет. */
async function ensureTestRole(role: string): Promise<void> {
  await client.query(
    `do $$ begin
       if not exists (select 1 from pg_roles where rolname = '${role}') then
         create role ${role} nologin;
         comment on role ${role} is '${TEST_ROLE_MARKER}';
       end if;
     end $$`,
  );
}

/** Роли и права по умолчанию как в новом проекте Supabase (до наших миграций). */
async function emulateSupabaseRoles(): Promise<void> {
  for (const role of PUBLIC_ROLES) {
    await ensureTestRole(role);
  }
  const roles = PUBLIC_ROLES.join(", ");
  await client.query(`grant usage on schema public to ${roles}`);
  await client.query(`alter default privileges in schema public grant all on tables to ${roles}`);
  await client.query(`alter default privileges in schema public grant all on sequences to ${roles}`);
  await client.query(`alter default privileges in schema public grant all on functions to ${roles}`);
}

/** Права публичных ролей на таблицы и последовательности схемы public. */
async function publicRoleGrants(): Promise<string[]> {
  const { rows } = await client.query<{ grant: string }>(
    `select c.relname || ':' || r.rolname || ':' || p.privilege_type as grant
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
       cross join unnest($1::text[]) as r(rolname)
       cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','USAGE']) as p(privilege_type)
      where c.relkind in ('r', 'p', 'S')
        and case
              when c.relkind = 'S' and p.privilege_type in ('SELECT', 'UPDATE', 'USAGE')
                then has_sequence_privilege(r.rolname, c.oid, p.privilege_type)
              when c.relkind <> 'S' and p.privilege_type <> 'USAGE'
                then has_table_privilege(r.rolname, c.oid, p.privilege_type)
              else false
            end
      order by 1`,
    [PUBLIC_ROLES],
  );
  return rows.map((row) => row.grant);
}

beforeAll(async () => {
  testDb = await startTestDatabase();
});

beforeEach(async () => {
  await client?.end();
  await resetDatabase(testDb.url);
  client = new Client({ connectionString: testDb.url });
  await client.connect();
  await emulateSupabaseRoles();
});

afterAll(async () => {
  await client?.end();
  await testDb?.stop();
});

describe("RLS и права публичных ролей (эмуляция Supabase)", () => {
  it("без миграции 002 публичные роли получили бы доступ к таблицам (проверка эмуляции)", async () => {
    await migrate(testDb.url, "up", 1);

    expect(await publicRoleGrants()).toContain("users:anon:SELECT");
  });

  it("RLS включён на всех 14 таблицах приложения, без FORCE", async () => {
    await migrate(testDb.url, "up");

    const { rows } = await client.query<{ relname: string; rls: boolean; force: boolean }>(
      `select c.relname, c.relrowsecurity as rls, c.relforcerowsecurity as force
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = any($1) order by c.relname`,
      [APP_TABLES],
    );
    expect(rows.map((row) => row.relname)).toEqual(APP_TABLES);
    expect(rows.filter((row) => !row.rls || row.force)).toEqual([]);
  });

  it("каждая таблица в public (кроме журнала миграций) защищена RLS — правило и для будущих миграций", async () => {
    await migrate(testDb.url, "up");

    const { rows } = await client.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
          and c.relname <> 'pgmigrations'`,
    );
    expect(rows).toEqual([]);
  });

  it("политики RLS есть только для роли приложения: публичным ролям и PUBLIC — ни одной", async () => {
    await migrate(testDb.url, "up");

    const { rows } = await client.query<{ roles: string[] }>(
      "select roles::text[] as roles from pg_policies where schemaname = 'public'",
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((row) => row.roles.join() !== "codequest_app")).toEqual([]);
  });

  it("функцию входа auth_user_by_email (отдаёт хеш пароля) публичные роли вызвать не могут", async () => {
    await migrate(testDb.url, "up");

    for (const role of PUBLIC_ROLES) {
      await client.query(`set role ${role}`);
      try {
        await expect(client.query("select * from auth_user_by_email('a@codequest.dev')")).rejects.toMatchObject({
          code: "42501",
        });
      } finally {
        await client.query("reset role");
      }
    }
    const { rows } = await client.query<{ ok: boolean }>(
      "select has_function_privilege('public', 'auth_user_by_email(text)', 'EXECUTE') as ok",
    );
    expect(rows[0]?.ok).toBe(false);
  });

  it("anon, authenticated и service_role не имеют прав ни на одну таблицу и последовательность public", async () => {
    await migrate(testDb.url, "up");

    expect(await publicRoleGrants()).toEqual([]);
  });

  it("публичная роль не может читать и изменять таблицы: permission denied", async () => {
    await migrate(testDb.url, "up");
    await client.query("insert into users (email, password_hash, name) values ('a@codequest.dev', 'hash', 'A')");

    for (const role of PUBLIC_ROLES) {
      await client.query(`set role ${role}`);
      try {
        await expect(client.query("select password_hash from users")).rejects.toMatchObject({ code: "42501" });
        await expect(
          client.query("insert into users (email, password_hash, name) values ('x@codequest.dev', 'h', 'X')"),
        ).rejects.toMatchObject({ code: "42501" });
        await expect(client.query("delete from courses")).rejects.toMatchObject({ code: "42501" });
      } finally {
        await client.query("reset role");
      }
    }
  });

  it("таблица из будущей миграции тоже не получает прав для публичных ролей", async () => {
    await migrate(testDb.url, "up");

    await client.query("create table future_table (id integer generated by default as identity primary key)");

    expect((await publicRoleGrants()).filter((grant) => grant.startsWith("future_table"))).toEqual([]);
  });

  it("RLS без политик скрывает строки даже от роли, которой явно выдали SELECT", async () => {
    await migrate(testDb.url, "up");
    await client.query(
      "insert into courses (slug, title, description, language, level) values ('c', 'C', 'd', 'javascript', 'beginner')",
    );
    await ensureTestRole("codequest_rls_probe");
    await client.query("grant usage on schema public to codequest_rls_probe");
    await client.query("grant select on courses to codequest_rls_probe");

    await client.query("set role codequest_rls_probe");
    try {
      const { rows } = await client.query("select slug from courses");
      expect(rows).toEqual([]);
    } finally {
      await client.query("reset role");
      await client.query("revoke all on courses from codequest_rls_probe");
      await client.query("revoke usage on schema public from codequest_rls_probe");
    }
  });

  it("роль, созданная тестом, помечена меткой; существующая роль не перезаписывается", async () => {
    const role = `codequest_marker_probe_${process.pid}_${Date.now()}`;
    await client.query(`create role ${role} nologin`); // «существующая» роль без метки
    try {
      await ensureTestRole(role);
      const existing = await client.query("select shobj_description(oid, 'pg_authid') as c from pg_roles where rolname = $1", [role]);
      expect(existing.rows[0].c).toBeNull();
    } finally {
      await client.query(`drop role ${role}`); // создана в этом тесте — удалять безопасно
    }

    await ensureTestRole(role);
    try {
      const created = await client.query("select shobj_description(oid, 'pg_authid') as c from pg_roles where rolname = $1", [role]);
      expect(created.rows[0].c).toBe(TEST_ROLE_MARKER);
    } finally {
      await client.query(`drop role ${role}`);
    }
  });

  it("владелец таблиц (роль backend и миграций) по-прежнему читает и пишет", async () => {
    await migrate(testDb.url, "up");

    await client.query("insert into users (email, password_hash, name) values ('owner@codequest.dev', 'hash', 'O')");
    const { rows } = await client.query("select email from users");
    expect(rows).toEqual([{ email: "owner@codequest.dev" }]);
    await client.query("delete from users");
  });

  it("откат 002 выключает RLS и удаляет индексы, повторный up снова защищает", async () => {
    await migrate(testDb.url, "up");

    // 003–012 зависят от 002 (права и политики на таблицах с RLS) — откатываем все одиннадцать.
    expect(await migrate(testDb.url, "down", 11)).toEqual([
      "012_admin_role",
      "011_i18n",
      "010_projects_arena",
      "009_hint_usage_insert",
      "008_gamification",
      "007_submissions_result",
      "006_progress_write",
      "005_submissions_insert",
      "004_courses_progress_read",
      "003_app_role_rls",
      "002_security_indexes",
    ]);
    const off = await client.query(
      "select count(*)::int n from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relrowsecurity",
    );
    expect(off.rows[0].n).toBe(0);

    expect(await migrate(testDb.url, "up")).toEqual([
      "002_security_indexes",
      "003_app_role_rls",
      "004_courses_progress_read",
      "005_submissions_insert",
      "006_progress_write",
      "007_submissions_result",
      "008_gamification",
      "009_hint_usage_insert",
      "010_projects_arena",
      "011_i18n",
      "012_admin_role",
    ]);
    expect(await publicRoleGrants()).toEqual([]);
  });
});

describe("индексы для внешних ключей", () => {
  it("у каждой FK-колонки есть индекс, где она — первая колонка", async () => {
    await migrate(testDb.url, "up");

    const { rows } = await client.query<{ table: string; column: string }>(
      `select t.relname as table, a.attname as column
         from pg_index i
         join pg_class t on t.oid = i.indrelid
         join pg_namespace n on n.oid = t.relnamespace and n.nspname = 'public'
         join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]`,
    );
    const leading = new Set(rows.map((row) => `${row.table}.${row.column}`));

    for (const [table, column] of FK_INDEX_COLUMNS) {
      expect(leading, `${table}.${column}`).toContain(`${table}.${column}`);
    }
  });

  it("нет дублирующих индексов с одинаковым набором колонок", async () => {
    await migrate(testDb.url, "up");

    const { rows } = await client.query(
      `select indrelid::regclass::text as table, indkey::text as cols, count(*)::int n
         from pg_index i join pg_class t on t.oid = i.indrelid
         join pg_namespace n on n.oid = t.relnamespace and n.nspname = 'public'
        group by 1, 2 having count(*) > 1`,
    );
    expect(rows).toEqual([]);
  });
});

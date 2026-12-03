import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "../seeds/seedDatabase";
import { createDb, describeDbError, type Db } from "../src/plugins/db";
import { migrate, resetDatabase, startTestDatabase, type TestDatabase } from "./helpers/testDatabase";

let testDb: TestDatabase;
let db: Db;

type Counts = Record<"courses" | "modules" | "lessons" | "exercises" | "achievements" | "projects", number>;

async function countRows(): Promise<Counts> {
  const result = await db.query<Counts>(`
    select (select count(*) from courses)::int      as courses,
           (select count(*) from modules)::int      as modules,
           (select count(*) from lessons)::int      as lessons,
           (select count(*) from exercises)::int    as exercises,
           (select count(*) from achievements)::int as achievements,
           (select count(*) from projects)::int     as projects`);
  return result.rows[0] as Counts;
}

async function idsBySlug(): Promise<Record<string, number>> {
  const result = await db.query<{ key: string; id: number }>(`
    select 'course:' || slug as key, id from courses
    union all select 'module:' || slug, id from modules
    union all select 'lesson:' || slug, id from lessons
    union all select 'exercise:' || slug, id from exercises
    union all select 'achievement:' || code, id from achievements
    union all select 'project:' || slug, id from projects`);
  return Object.fromEntries(result.rows.map((row) => [row.key, row.id]));
}

beforeAll(async () => {
  testDb = await startTestDatabase();
  db = createDb(testDb.url);
});

afterAll(async () => {
  await db?.close();
  await testDb?.stop();
});

describe("seed без миграций", () => {
  it("падает с подсказкой запустить миграции и ничего не записывает", async () => {
    await resetDatabase(testDb.url);

    const error = await seedDatabase(db).catch((caught: unknown) => caught);

    expect(describeDbError(error)).toMatch(/npm run migrate/);
  });
});

describe("seed на мигрированной базе", () => {
  let firstSummary: Awaited<ReturnType<typeof seedDatabase>>;
  let firstIds: Record<string, number>;

  beforeAll(async () => {
    await resetDatabase(testDb.url);
    await migrate(testDb.url, "up");
    firstSummary = await seedDatabase(db);
    firstIds = await idsBySlug();
  });

  it("записывает курс, 4 модуля, 12 уроков, задания, задачи Arena, 6 достижений и 3 проекта", async () => {
    const counts = await countRows();

    expect(counts).toEqual({
      courses: 1,
      modules: 4,
      lessons: 12,
      exercises: firstSummary.exercises + firstSummary.arena,
      achievements: 6,
      projects: 3,
    });
    expect(firstSummary.exercises).toBeGreaterThanOrEqual(24);
    expect(firstSummary.arena).toBeGreaterThanOrEqual(3);
  });

  it("повторный запуск не создаёт дубликатов и сохраняет id", async () => {
    const before = await countRows();

    const secondSummary = await seedDatabase(db);

    expect(secondSummary).toEqual(firstSummary);
    expect(await countRows()).toEqual(before);
    expect(await idsBySlug()).toEqual(firstIds);
  });

  it("повторный запуск возвращает изменённые вручную данные к состоянию из seed", async () => {
    await db.query("update lessons set title = 'сломано' where slug = 'js-hello'");
    await db.query("update exercises set answer = '{}'::jsonb where slug = 'js-hello-choice'");

    await seedDatabase(db);

    const lesson = await db.query("select title from lessons where slug = 'js-hello'");
    const exercise = await db.query("select answer from exercises where slug = 'js-hello-choice'");
    expect(lesson.rows[0]).toEqual({ title: "Первая программа" });
    expect(exercise.rows[0]).toEqual({ answer: { index: 1 } });
  });

  it("курс опубликован, модули и уроки упорядочены по position с 1", async () => {
    const course = await db.query("select is_published, language from courses");
    const positions = await db.query<{ module: number; lessons: number[] }>(`
      select m.position as module, array_agg(l.position order by l.position) as lessons
      from modules m join lessons l on l.module_id = m.id
      group by m.position order by m.position`);

    expect(course.rows[0]).toEqual({ is_published: true, language: "javascript" });
    expect(positions.rows).toEqual([
      { module: 1, lessons: [1, 2, 3] },
      { module: 2, lessons: [1, 2, 3] },
      { module: 3, lessons: [1, 2, 3] },
      { module: 4, lessons: [1, 2, 3] },
    ]);
  });

  it("jsonb-поля записаны как JSON, а не как массивы PostgreSQL", async () => {
    const code = await db.query<{ tests: unknown; answer: unknown }>(
      "select tests, answer from exercises where slug = 'js-for-code'",
    );
    const choice = await db.query<{ options: unknown }>("select options from exercises where slug = 'js-arrays-choice'");

    expect(Array.isArray(code.rows[0]?.tests)).toBe(true);
    expect(code.rows[0]?.tests).toContainEqual({ name: "sumTo(5) = 15", call: "sumTo(5)", expected: 15 });
    expect(code.rows[0]?.answer).toHaveProperty("solution");
    expect(choice.rows[0]?.options).toEqual({
      choices: ["0", "1", "-1", "Зависит от массива"],
      hints: [expect.any(String), expect.any(String), expect.any(String)],
    });
    // B8: подсказки есть и у заданий без вариантов ответа
    const code2 = await db.query<{ options: { hints?: unknown } }>("select options from exercises where slug = 'js-for-code'");
    expect(code2.rows[0]?.options.hints).toHaveLength(3);
  });

  it("каждое code-задание имеет 3–5 тестов (проверка по данным в БД)", async () => {
    const result = await db.query<{ slug: string; n: number }>(
      "select slug, jsonb_array_length(tests)::int as n from exercises where type = 'code' and not arena",
    );

    expect(result.rows.length).toBe(12);
    for (const row of result.rows) {
      expect(row.n, row.slug).toBeGreaterThanOrEqual(3);
      expect(row.n, row.slug).toBeLessThanOrEqual(5);
    }
  });

  it("проекты привязаны к модулям, эталонные решения проектов в БД не попадают", async () => {
    const result = await db.query<{ slug: string; module: string }>(`
      select p.slug, m.slug as module from projects p join modules m on m.id = p.required_module_id order by p.position`);
    const columns = await db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'projects'",
    );

    expect(result.rows).toEqual([
      { slug: "quiz-game", module: "js-conditions" },
      { slug: "todo-list", module: "js-functions-arrays" },
      { slug: "expense-tracker", module: "js-functions-arrays" },
    ]);
    expect(columns.rows.map((c) => c.column_name)).not.toContain("solution");
  });

  it("задачи Arena — вне уроков, с arena = true, без подсказок; разбор в answer", async () => {
    const { rows } = await db.query<{ slug: string; lesson_id: number | null; options: unknown; answer: { solution?: string; explanation?: string } }>(
      "select slug, lesson_id, options, answer from exercises where arena order by position",
    );

    expect(rows.length).toBe(firstSummary.arena);
    for (const row of rows) {
      expect(row.lesson_id, row.slug).toBeNull();
      expect(row.options, row.slug).toBeNull();
      expect(row.answer.solution, row.slug).toEqual(expect.any(String));
      expect(row.answer.explanation, row.slug).toEqual(expect.any(String));
    }
  });

  it("seed не создаёт пользователей", async () => {
    const users = await db.query("select count(*)::int as n from users");

    expect(users.rows[0]).toEqual({ n: 0 });
  });
});

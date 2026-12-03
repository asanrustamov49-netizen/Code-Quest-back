import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, USER_CONTEXT_SETTING, type Db } from "../src/plugins/db";
import { startTestDatabase, type TestDatabase } from "./helpers/testDatabase";

/**
 * Передача id пользователя в транзакцию PostgreSQL (`app.user_id`) и отсутствие утечки
 * между запросами, когда пул отдаёт то же самое соединение.
 *
 * Пул с max: 1 гарантирует повторное использование соединения; это подтверждается pg_backend_pid().
 * Ограничение PGlite: все клиенты pglite-socket делят ОДНУ сессию Postgres, поэтому настоящая
 * параллельность разных соединений здесь не воспроизводится — её проверяет прогон с TEST_DATABASE_URL.
 */
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

let testDb: TestDatabase;
let db: Db;

beforeAll(async () => {
  testDb = await startTestDatabase();
  db = createDb(testDb.url, { max: 1 });
});

afterAll(async () => {
  await db?.close();
  await testDb?.stop();
});

type Snapshot = { userId: string | null; pid: number };

const SNAPSHOT_SQL = `select current_setting('${USER_CONTEXT_SETTING}', true) as "userId", pg_backend_pid() as pid`;

/** Пустая строка и NULL одинаково означают «нет пользователя» (после сброса GUC бывает ''). */
function normalize(row: Snapshot): Snapshot {
  return { userId: row.userId === "" ? null : row.userId, pid: row.pid };
}

async function snapshotOutside(): Promise<Snapshot> {
  const { rows } = await db.query<Snapshot>(SNAPSHOT_SQL);
  return normalize(rows[0]!);
}

describe("withUserContext: контекст внутри транзакции", () => {
  it("id пользователя виден внутри транзакции (положительный контроль)", async () => {
    const inside = await db.withUserContext(USER_A, async (client) => normalize((await client.query<Snapshot>(SNAPSHOT_SQL)).rows[0]!));

    expect(inside.userId).toBe(USER_A);
  });

  it("возвращает результат функции", async () => {
    await expect(db.withUserContext(USER_A, async () => "готово")).resolves.toBe("готово");
  });

  it("контекст устанавливается до первого запроса функции и держится всю транзакцию", async () => {
    const seen = await db.withUserContext(USER_A, async (client) => {
      const first = await client.query<Snapshot>(SNAPSHOT_SQL);
      await client.query("select 1");
      const second = await client.query<Snapshot>(SNAPSHOT_SQL);
      return [normalize(first.rows[0]!).userId, normalize(second.rows[0]!).userId];
    });

    expect(seen).toEqual([USER_A, USER_A]);
  });
});

describe("withUserContext: нет утечки на переиспользованном соединении", () => {
  it("после COMMIT следующий запрос на том же соединении не видит пользователя", async () => {
    const insidePid = await db.withUserContext(USER_A, async (client) => (await client.query<Snapshot>(SNAPSHOT_SQL)).rows[0]!.pid);

    const after = await snapshotOutside();

    expect(after.pid).toBe(insidePid); // то же соединение из пула
    expect(after.userId).toBeNull();
  });

  it("после исключения в функции (ROLLBACK) контекст не остаётся", async () => {
    await expect(
      db.withUserContext(USER_A, async () => {
        throw new Error("сбой в обработчике");
      }),
    ).rejects.toThrow("сбой в обработчике");

    expect((await snapshotOutside()).userId).toBeNull();
  });

  it("после ошибки SQL внутри транзакции контекст не остаётся", async () => {
    await expect(
      db.withUserContext(USER_A, async (client) => {
        await client.query("select 1 / 0");
      }),
    ).rejects.toMatchObject({ code: "22012" });

    expect((await snapshotOutside()).userId).toBeNull();
  });

  it("обычная withTransaction после withUserContext не видит пользователя", async () => {
    await db.withUserContext(USER_A, async () => undefined);

    const seen = await db.withTransaction(async (client) => normalize((await client.query<Snapshot>(SNAPSHOT_SQL)).rows[0]!).userId);

    expect(seen).toBeNull();
  });

  it("следующий пользователь на том же соединении видит только себя", async () => {
    await db.withUserContext(USER_A, async () => undefined);

    const seenByB = await db.withUserContext(USER_B, async (client) => normalize((await client.query<Snapshot>(SNAPSHOT_SQL)).rows[0]!).userId);

    expect(seenByB).toBe(USER_B);
  });

  it("одновременные запросы двух пользователей видят каждый своего (на PGlite выполняются по очереди)", async () => {
    const wide = createDb(testDb.url, { max: 2 });
    try {
      const read = (userId: string) =>
        wide.withUserContext(userId, async (client) => {
          await client.query("select pg_sleep(0.05)");
          return normalize((await client.query<Snapshot>(SNAPSHOT_SQL)).rows[0]!).userId;
        });

      const [a, b] = await Promise.all([read(USER_A), read(USER_B)]);

      expect([a, b]).toEqual([USER_A, USER_B]);
    } finally {
      await wide.close();
    }
  });
});

describe("withUserContext: входные данные", () => {
  it.each(["", "not-a-uuid", `${USER_A}' or '1'='1`])("отклоняет id %j, не открывая транзакцию", async (bad) => {
    let called = false;

    await expect(
      db.withUserContext(bad, async () => {
        called = true;
      }),
    ).rejects.toThrow(/uuid/i);

    expect(called).toBe(false);
    expect((await snapshotOutside()).userId).toBeNull();
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { checkDbConnection, createDb, DbConnectionError, describeDbError, type Db } from "../src/plugins/db";
import { logger } from "../src/plugins/logger";
import { getClosedPort, startPgliteProcess, startTestDatabase, type TestDatabase } from "./helpers/testDatabase";

let testDb: TestDatabase;
let db: Db;

beforeAll(async () => {
  testDb = await startTestDatabase();
  db = createDb(testDb.url);
  await db.query("create table if not exists db_plugin_test (id int primary key, note text not null)");
});

afterAll(async () => {
  await db?.close();
  await testDb?.stop();
});

describe("createDb: запросы", () => {
  it("выполняет параметризованный запрос к настоящему PostgreSQL", async () => {
    const result = await db.query<{ sum: number }>("select $1::int + $2::int as sum", [2, 3]);

    expect(result.rows).toEqual([{ sum: 5 }]);
  });

  it("выдерживает параллельные запросы через пул", async () => {
    const results = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((n) => db.query<{ n: number }>("select $1::int as n", [n])),
    );

    expect(results.map((r) => r.rows[0]?.n)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("checkDbConnection проходит для доступной базы", async () => {
    await expect(checkDbConnection(db)).resolves.toBeUndefined();
  });
});

describe("createDb: таймаут запроса", () => {
  it("запрос дольше queryTimeoutMs отклоняется, а не висит", async () => {
    // PGlite в процессе теста блокирует поток на pg_sleep (WASM), и таймеры pg не срабатывают.
    // Поэтому здесь — PostgreSQL в отдельном процессе (или внешний TEST_DATABASE_URL).
    const server = process.env.TEST_DATABASE_URL ? undefined : await startPgliteProcess();
    const quick = createDb(server?.url ?? testDb.url, { queryTimeoutMs: 300 });
    try {
      const started = Date.now();
      await expect(quick.query("select pg_sleep(3)")).rejects.toThrow(/timeout/i);
      expect(Date.now() - started).toBeLessThan(2500);
    } finally {
      await quick.close();
      server?.stop();
    }
  });
});

describe("withTransaction", () => {
  it("фиксирует изменения при успехе и возвращает результат функции", async () => {
    const value = await db.withTransaction(async (client) => {
      await client.query("insert into db_plugin_test (id, note) values (1, 'commit')");
      return "готово";
    });

    const rows = await db.query("select note from db_plugin_test where id = 1");
    expect(value).toBe("готово");
    expect(rows.rows).toEqual([{ note: "commit" }]);
  });

  it("откатывает все изменения при ошибке и пробрасывает исходную ошибку", async () => {
    const failure = new Error("сбой посреди транзакции");

    await expect(
      db.withTransaction(async (client) => {
        await client.query("insert into db_plugin_test (id, note) values (2, 'rollback')");
        throw failure;
      }),
    ).rejects.toBe(failure);

    const rows = await db.query("select * from db_plugin_test where id = 2");
    expect(rows.rowCount).toBe(0);
  });

  it("откатывает транзакцию при ошибке SQL и пул остаётся рабочим", async () => {
    await expect(
      db.withTransaction(async (client) => {
        await client.query("insert into db_plugin_test (id, note) values (3, 'x')");
        await client.query("insert into db_plugin_test (id, note) values (3, 'duplicate')");
      }),
    ).rejects.toMatchObject({ code: "23505" });

    const rows = await db.query("select * from db_plugin_test where id = 3");
    expect(rows.rowCount).toBe(0);
    await expect(db.query("select 1")).resolves.toBeTruthy();
  });
});

describe("ошибки подключения", () => {
  it("недоступный сервер → DbConnectionError с понятным текстом, без пароля, быстро", async () => {
    const port = await getClosedPort();
    const unreachable = createDb(`postgres://app:very-secret-pw@127.0.0.1:${port}/codequest`, {
      connectionTimeoutMs: 2000,
    });
    const startedAt = Date.now();

    let error: unknown;
    try {
      await checkDbConnection(unreachable);
    } catch (caught) {
      error = caught;
    } finally {
      await unreachable.close();
    }

    expect(error).toBeInstanceOf(DbConnectionError);
    const message = (error as Error).message;
    expect(message).toMatch(/не принимает подключения/);
    expect(message).toContain(`127.0.0.1:${port}`);
    expect(message).not.toContain("very-secret-pw");
    expect(Date.now() - startedAt).toBeLessThan(5000);
  });

  it("после close() запросы отклоняются, повторный close() безопасен", async () => {
    const shortLived = createDb(testDb.url);
    await shortLived.query("select 1");

    await shortLived.close();
    await expect(shortLived.close()).resolves.toBeUndefined();
    await expect(shortLived.query("select 1")).rejects.toThrow();
  });

  it("ошибка простаивающего соединения логируется, а не роняет процесс", async () => {
    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    const local = createDb(testDb.url);
    const client = await local.withTransaction(async (c) => c);
    // Имитируем обрыв уже выданного соединения: pg эмитит 'error' на пуле.
    client.emit("error", Object.assign(new Error("terminating connection"), { code: "57P01" }));

    expect(spy).toHaveBeenCalledWith(
      "Ошибка соединения с базой данных",
      expect.objectContaining({ reason: expect.stringMatching(/сервер БД разорвал соединение/) }),
    );
    spy.mockRestore();
    await local.close();
  });
});

describe("describeDbError: понятные сообщения", () => {
  it.each([
    [{ code: "28P01", message: "password authentication failed" }, /неверный логин или пароль/],
    [{ code: "3D000", message: 'database "x" does not exist' }, /базы данных не существует/],
    [{ code: "ENOTFOUND", hostname: "db.example.com" }, /хост db\.example\.com не найден/],
    [{ code: "ECONNREFUSED", address: "10.0.0.1", port: 5432 }, /10\.0\.0\.1:5432 не принимает подключения/],
    [{ code: "ETIMEDOUT" }, /истекло время ожидания/],
    [new Error("timeout exceeded when trying to connect"), /истекло время ожидания/],
    [{ code: "42P01", message: 'relation "courses" does not exist' }, /npm run migrate/],
    [{ code: "57P01" }, /сервер БД разорвал соединение/],
  ])("%o", (error, expected) => {
    expect(describeDbError(error)).toMatch(expected);
  });

  it("ECONNREFUSED внутри AggregateError (localhost → ::1 и 127.0.0.1) тоже распознаётся", () => {
    const aggregate = Object.assign(
      new AggregateError([Object.assign(new Error("x"), { code: "ECONNREFUSED", address: "::1", port: 5432 })]),
      { code: "ECONNREFUSED" },
    );

    expect(describeDbError(aggregate)).toMatch(/не принимает подключения/);
  });

  it("неизвестную ошибку описывает её сообщением", () => {
    expect(describeDbError(new Error("что-то странное"))).toContain("что-то странное");
  });
});

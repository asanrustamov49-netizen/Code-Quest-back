import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { runner } from "node-pg-migrate";
import { Client } from "pg";

/**
 * Настоящий PostgreSQL для интеграционных тестов.
 *
 * - Если задан TEST_DATABASE_URL — используется эта база (например, локальный PostgreSQL).
 *   ВНИМАНИЕ: схема public в ней пересоздаётся. Поэтому имя базы обязано содержать "test".
 * - Иначе поднимается PGlite (PostgreSQL, собранный в WASM) с TCP-сервером:
 *   драйвер `pg` подключается к нему так же, как к обычному серверу.
 */
export type TestDatabase = {
  url: string;
  stop: () => Promise<void>;
};

export const MIGRATIONS_DIR = path.join(process.cwd(), "migrations");
export const MIGRATIONS_TABLE = "pgmigrations";

export async function startTestDatabase(): Promise<TestDatabase> {
  const externalUrl = process.env.TEST_DATABASE_URL;
  if (externalUrl) {
    assertIsTestDatabase(externalUrl);
    await resetDatabase(externalUrl);
    return { url: externalUrl, stop: async () => {} };
  }

  const db = await PGlite.create();
  const port = await getFreePort();
  const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 20 });
  await server.start();

  return {
    url: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`,
    stop: async () => {
      await server.stop();
      await db.close();
    },
  };
}

/** Полностью очищает схему public (включая таблицу миграций). */
export async function resetDatabase(url: string): Promise<void> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("drop schema if exists public cascade");
    await client.query("create schema public");
  } finally {
    await client.end();
  }
}

/** Тот же движок миграций и те же настройки, что у `npm run migrate`. */
export async function migrate(url: string, direction: "up" | "down", count = Infinity): Promise<string[]> {
  const applied = await runner({
    databaseUrl: url,
    dir: MIGRATIONS_DIR,
    migrationsTable: MIGRATIONS_TABLE,
    direction,
    count,
    singleTransaction: true,
    log: () => {},
  });
  return applied.map((migration) => migration.name);
}

function assertIsTestDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!databaseName.toLowerCase().includes("test")) {
    throw new Error(
      `TEST_DATABASE_URL указывает на базу "${databaseName}". Тесты пересоздают схему public, ` +
        `поэтому имя базы должно содержать "test".`,
    );
  }
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

/**
 * PGlite-сервер в ОТДЕЛЬНОМ процессе. Нужен для тестов, где запрос должен «висеть»
 * (pg_sleep): PGlite внутри процесса теста блокирует поток, и таймеры клиента не срабатывают.
 */
export async function startPgliteProcess(): Promise<{ url: string; stop: () => void }> {
  const port = await getFreePort();
  const script = path.join(process.cwd(), "node_modules", "@electric-sql", "pglite-socket", "dist", "scripts", "server.js");
  const child = spawn(process.execPath, [script, "-p", String(port), "-h", "127.0.0.1"], { stdio: "ignore" });
  const url = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;

  const deadline = Date.now() + 20_000;
  for (;;) {
    const client = new Client({ connectionString: url });
    try {
      await client.connect();
      await client.end();
      break;
    } catch {
      await client.end().catch(() => {});
      if (Date.now() > deadline) {
        child.kill();
        throw new Error("PGlite-сервер в отдельном процессе не запустился за 20 с");
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  return { url, stop: () => child.kill() };
}

/** Порт, на котором гарантированно никто не слушает (для тестов ошибок подключения). */
export async function getClosedPort(): Promise<number> {
  return getFreePort();
}

import type { Express } from "express";
import { createApi, type ApiConfig } from "../../src/createApi";
import { createDb, type Db } from "../../src/plugins/db";
import { migrate, resetDatabase, startTestDatabase, type TestDatabase } from "./testDatabase";

/** Секрет только для тестов (≥ 32 символов, как требует env). */
export const TEST_JWT_SECRET = "test-jwt-secret-0123456789abcdef-0123456789";

export const TEST_ORIGIN = "http://localhost:3000";

/**
 * Конфигурация API для тестов поверх настоящей БД.
 * - bcrypt с минимальной стоимостью (4), чтобы тесты были быстрыми;
 * - высокий лимит auth-запросов: supertest шлёт всё с одного IP, а тесты лимита задают его явно.
 */
export function testApiConfig(db: Db, overrides: Partial<ApiConfig> = {}): ApiConfig {
  return {
    corsOrigins: [TEST_ORIGIN],
    db,
    auth: { jwtSecret: TEST_JWT_SECRET, jwtExpiresIn: "7d", bcryptRounds: 4 },
    rateLimit: { authPerMinute: 1000 },
    ...overrides,
  };
}

export type TestApi = {
  app: Express;
  db: Db;
  url: string;
  /** Очистить пользовательские данные между тестами (контент и схема остаются). */
  clearUsers: () => Promise<void>;
  stop: () => Promise<void>;
};

/** Поднимает PostgreSQL (PGlite или TEST_DATABASE_URL), применяет миграции и собирает API. */
export async function startTestApi(overrides: Partial<ApiConfig> = {}): Promise<TestApi> {
  const testDb: TestDatabase = await startTestDatabase();
  await resetDatabase(testDb.url);
  await migrate(testDb.url, "up");
  const db = createDb(testDb.url);
  const app = createApi(testApiConfig(db, overrides));

  return {
    app,
    db,
    url: testDb.url,
    clearUsers: async () => {
      await db.query("delete from users");
    },
    stop: async () => {
      await db.close();
      await testDb.stop();
    },
  };
}

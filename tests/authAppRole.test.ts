import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "../src/plugins/logger";
import { startTestApi, type TestApi } from "./helpers/testApi";

/**
 * API действительно работает под ролью codequest_app, а не под владельцем таблиц.
 * Без этого auth-тесты прошли бы и под владельцем (он обходит RLS): здесь у роли отбирается
 * одно право — и эндпоинт обязан сломаться. Права возвращаются в finally.
 */
let api: TestApi;

beforeAll(async () => {
  api = await startTestApi();
});

beforeEach(async () => {
  await api.clearUsers();
});

afterAll(async () => {
  await api?.stop();
});

const USER = { email: "role@codequest.dev", password: "role-check-pass-1", name: "Роль" };

async function withRevoked(revoke: string, grant: string, fn: () => Promise<void>): Promise<void> {
  await api.db.query(revoke);
  const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
  try {
    await fn();
  } finally {
    spy.mockRestore();
    await api.db.query(grant);
  }
}

describe("эндпоинты авторизации зависят от прав роли codequest_app", () => {
  it("без SELECT на user_stats у роли → GET /auth/me падает; с правом — 200", async () => {
    const token = (await request(api.app).post("/auth/register").send(USER)).body.data.token as string;

    await withRevoked("revoke select on user_stats from codequest_app", "grant select on user_stats to codequest_app", async () => {
      const res = await request(api.app).get("/auth/me").set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(500);
    });

    const res = await request(api.app).get("/auth/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  it("без EXECUTE на auth_user_by_email у роли → login падает; с правом — 200", async () => {
    await request(api.app).post("/auth/register").send(USER);
    const login = () => request(api.app).post("/auth/login").send({ email: USER.email, password: USER.password });

    await withRevoked(
      "revoke execute on function auth_user_by_email(text) from codequest_app",
      "grant execute on function auth_user_by_email(text) to codequest_app",
      async () => {
        expect((await login()).status).toBe(500);
      },
    );

    expect((await login()).status).toBe(200);
  });

  it("без INSERT на users у роли → регистрация падает", async () => {
    await withRevoked(
      "revoke insert on users from codequest_app",
      "grant insert (id, email, password_hash, name) on users to codequest_app",
      async () => {
        expect((await request(api.app).post("/auth/register").send(USER)).status).toBe(500);
      },
    );
  });
});

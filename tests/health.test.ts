import net from "node:net";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApi } from "../src/createApi";
import { createDb } from "../src/plugins/db";
import { startTestApi, testApiConfig, type TestApi } from "./helpers/testApi";
import { getClosedPort } from "./helpers/testDatabase";

let api: TestApi;

beforeAll(async () => {
  api = await startTestApi();
});

afterAll(async () => {
  await api?.stop();
});

describe("GET /health", () => {
  it("база доступна → 200 и статус ok", async () => {
    const res = await request(api.app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: "ok" } });
  });

  it("база не принимает подключения → 503 SERVICE_UNAVAILABLE", async () => {
    const db = createDb(`postgres://u:p@127.0.0.1:${await getClosedPort()}/x`, { connectionTimeoutMs: 1000 });
    try {
      const res = await request(createApi(testApiConfig(db))).get("/health");

      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: { code: "SERVICE_UNAVAILABLE", message: "База данных недоступна" } });
    } finally {
      await db.close();
    }
  });

  it("база молчит → 503 не позже таймаута проверки, а не через 5 с ожидания подключения", async () => {
    const silent = net.createServer(() => {}); // принимает TCP и не отвечает
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    const port = (silent.address() as net.AddressInfo).port;
    const db = createDb(`postgres://u:p@127.0.0.1:${port}/x`);
    try {
      const started = Date.now();
      const res = await request(createApi(testApiConfig(db, { healthDbTimeoutMs: 300 }))).get("/health");

      expect(res.status).toBe(503);
      expect(Date.now() - started).toBeLessThan(2000);
    } finally {
      silent.close();
      await db.close();
    }
  });
});

describe("неизвестный маршрут", () => {
  it("отвечает 404 в едином формате ошибки", async () => {
    const res = await request(api.app).get("/nope");

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(typeof res.body.error.message).toBe("string");
  });
});

describe("битый JSON в теле запроса", () => {
  it("отвечает 400 INVALID_JSON, а не 500", async () => {
    const res = await request(api.app)
      .post("/health")
      .set("Content-Type", "application/json")
      .send("{ not json");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });
});

describe("заголовки безопасности (helmet, B10)", () => {
  it.each([
    ["успешный ответ", "/health"],
    ["ошибка", "/nope"],
  ])("%s: nosniff, HSTS, запрет фреймов, без X-Powered-By; CORS не ломается", async (_name, path) => {
    const res = await request(api.app).get(path).set("Origin", "http://localhost:3000");

    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["strict-transport-security"]).toMatch(/max-age=\d+/);
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
  });
});

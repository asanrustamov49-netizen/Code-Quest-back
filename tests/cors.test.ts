import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApi } from "../src/createApi";
import { startTestApi, testApiConfig, type TestApi } from "./helpers/testApi";

const ALLOWED = "http://localhost:3000";
const ALLOWED_2 = "https://codequest.vercel.app";
const FOREIGN = "https://evil.example.com";

let api: TestApi;
let app: Express;

beforeAll(async () => {
  api = await startTestApi({ corsOrigins: [ALLOWED, ALLOWED_2] });
  app = api.app;
});

afterAll(async () => {
  await api?.stop();
});

function expectNoCorsHeaders(headers: Record<string, unknown>) {
  expect(headers["access-control-allow-origin"]).toBeUndefined();
  expect(headers["access-control-allow-methods"]).toBeUndefined();
  expect(headers["access-control-allow-headers"]).toBeUndefined();
}

function expectNeverWildcardOrCredentials(headers: Record<string, unknown>) {
  expect(headers["access-control-allow-origin"]).not.toBe("*");
  expect(headers["access-control-allow-credentials"]).toBeUndefined();
}

describe("CORS: обычные запросы", () => {
  it("разрешённый Origin получает свой Access-Control-Allow-Origin и Vary: Origin", async () => {
    const res = await request(app).get("/health").set("Origin", ALLOWED);

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED);
    expect(res.headers["vary"]).toMatch(/Origin/);
    expectNeverWildcardOrCredentials(res.headers);
  });

  it("каждый origin из списка получает именно себя, а не первый из списка", async () => {
    const res = await request(app).get("/health").set("Origin", ALLOWED_2);

    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED_2);
  });

  it("чужой Origin: запрос обработан, но CORS-заголовков нет", async () => {
    const res = await request(app).get("/health").set("Origin", FOREIGN);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: "ok" } });
    expectNoCorsHeaders(res.headers);
    expect(res.headers["vary"]).toMatch(/Origin/);
  });

  it("origin, отличающийся только завершающим слешем, не считается разрешённым", async () => {
    const res = await request(app).get("/health").set("Origin", `${ALLOWED}/`);

    expectNoCorsHeaders(res.headers);
  });

  it("запрос без Origin (curl, мобильное приложение) работает как обычно", async () => {
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: "ok" } });
    expectNoCorsHeaders(res.headers);
  });

  it("404 для разрешённого Origin содержит CORS-заголовок и единый формат ошибки", async () => {
    const res = await request(app).get("/nope").set("Origin", ALLOWED);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED);
    expectNeverWildcardOrCredentials(res.headers);
  });

  it("400 INVALID_JSON для разрешённого Origin тоже содержит CORS-заголовок", async () => {
    const res = await request(app)
      .post("/health")
      .set("Origin", ALLOWED)
      .set("Content-Type", "application/json")
      .send("{ bad");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED);
  });
});

describe("CORS: preflight OPTIONS", () => {
  function preflight(origin: string, requestHeaders = "authorization,content-type", method = "POST") {
    return request(app)
      .options("/health")
      .set("Origin", origin)
      .set("Access-Control-Request-Method", method)
      .set("Access-Control-Request-Headers", requestHeaders);
  }

  it("для разрешённого Origin отвечает 204 с пустым телом", async () => {
    const res = await preflight(ALLOWED);

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED);
    expect(res.headers["vary"]).toMatch(/Origin/);
  });

  it("разрешает заголовки Authorization и Content-Type", async () => {
    const res = await preflight(ALLOWED);
    const allowedHeaders = String(res.headers["access-control-allow-headers"]).toLowerCase();

    expect(allowedHeaders).toContain("authorization");
    expect(allowedHeaders).toContain("content-type");
  });

  it("разрешает методы GET, POST, PATCH, DELETE и кэширует preflight на 10 минут", async () => {
    const res = await preflight(ALLOWED);
    const methods = String(res.headers["access-control-allow-methods"]).split(",");

    expect(methods).toEqual(expect.arrayContaining(["GET", "POST", "PATCH", "DELETE"]));
    expect(res.headers["access-control-max-age"]).toBe("600");
  });

  it("не включает credentials и не отдаёт *", async () => {
    const res = await preflight(ALLOWED);

    expectNeverWildcardOrCredentials(res.headers);
  });

  it("для чужого Origin не отдаёт CORS-заголовков", async () => {
    const res = await preflight(FOREIGN);

    expectNoCorsHeaders(res.headers);
    expectNeverWildcardOrCredentials(res.headers);
  });
});

describe("CORS: пустой allowlist", () => {
  it("не разрешает ни один origin", async () => {
    const closed = createApi(testApiConfig(api.db, { corsOrigins: [] }));
    const res = await request(closed).get("/health").set("Origin", ALLOWED);

    expect(res.status).toBe(200);
    expectNoCorsHeaders(res.headers);
  });
});

import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openApiSpec } from "../src/docs/openapi";
import { startTestApi, type TestApi } from "./helpers/testApi";

/** Спецификация совпадает с API: каждый описанный маршрут существует (не 404 NOT_FOUND маршрута). */
let api: TestApi;

beforeAll(async () => {
  api = await startTestApi();
});

afterAll(async () => {
  await api?.stop();
});

describe("/docs", () => {
  it("отдаёт OpenAPI JSON и Swagger UI", async () => {
    const json = await request(api.app).get("/docs/openapi.json");
    expect(json.status).toBe(200);
    expect(json.body.openapi).toBe("3.1.0");

    const ui = await request(api.app).get("/docs/").redirects(1);
    expect(ui.status).toBe(200);
    expect(ui.text).toContain("swagger-ui");
  });

  it("каждый путь и метод спецификации есть в API", async () => {
    for (const [path, methods] of Object.entries(openApiSpec.paths)) {
      for (const method of Object.keys(methods) as ("get" | "post" | "patch")[]) {
        const res = await request(api.app)[method](path.replace("{id}", "1")).send({});
        const missingRoute = res.status === 404 && res.body?.error?.code === "NOT_FOUND" && /маршрут|route/i.test(res.body.error.message);
        expect(missingRoute, `${method.toUpperCase()} ${path}`).toBe(false);
      }
    }
  });
});

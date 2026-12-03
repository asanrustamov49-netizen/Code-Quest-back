import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runSmoke } from "../scripts/smoke";
import { seedDatabase } from "../seeds/seedDatabase";
import { TEST_ORIGIN, startTestApi, type TestApi } from "./helpers/testApi";

/** Smoke-скрипт B10 против настоящего HTTP-сервера на засеянной тестовой базе. */

let api: TestApi;
let server: Server;
let url = "";

beforeAll(async () => {
  api = await startTestApi();
  await seedDatabase(api.db);
  server = api.app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  await api?.stop();
});

describe("npm run smoke", () => {
  it("все шаги проходят, включая CORS preflight для фронтенда", async () => {
    const steps = await runSmoke(`${url}/`, TEST_ORIGIN);

    expect(steps.filter((s) => !s.ok)).toEqual([]);
    expect(steps.map((s) => s.name)).toEqual([
      "GET /health",
      `CORS preflight для ${TEST_ORIGIN}`,
      "POST /auth/register",
      "POST /auth/login",
      "GET /courses → курс → первый урок",
      "GET /lessons/:id → submit кода → passed",
      "GET /stats",
      "GET /progress, /achievements, /projects, /arena",
      "POST /mentor/hint, /mentor/chat",
    ]);
    expect(steps.find((s) => s.name.startsWith("POST /mentor"))?.detail).toContain("fallback");
  });

  it("--require-ai: наставник в офлайн-режиме — шаг падает (ключ Claude API не работает)", async () => {
    const steps = await runSmoke(url, undefined, { requireAi: true });

    const mentor = steps.find((s) => s.name.startsWith("POST /mentor"));
    expect(mentor).toMatchObject({ ok: false });
    expect(mentor?.detail).toMatch(/ANTHROPIC_API_KEY/);
  });

  it("недоступный API — шаг health падает, а не весь скрипт", async () => {
    const steps = await runSmoke("http://127.0.0.1:9");

    expect(steps[0]).toMatchObject({ name: "GET /health", ok: false });
  });
});

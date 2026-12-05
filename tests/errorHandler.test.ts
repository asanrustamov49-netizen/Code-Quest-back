import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { errorHandler } from "../src/middlewares/errorHandler";
import { AppError } from "../src/utils/AppError";
import { logger } from "../src/plugins/logger";

function buildApp() {
  const app = express();
  app.get("/app-error", () => {
    throw new AppError(400, "X", { ru: "m", ky: "m", en: "m" });
  });
  app.get("/app-error-details", () => {
    throw new AppError(409, "EMAIL_TAKEN", { ru: "Email уже занят", ky: "Email бош эмес", en: "Email is taken" }, { field: "email" });
  });
  app.get("/crash", () => {
    throw new Error("secret internal detail");
  });
  app.get("/async-crash", async () => {
    throw new Error("async boom");
  });
  app.use(errorHandler);
  return app;
}

describe("errorHandler", () => {
  const app = buildApp();

  it("AppError → его статус, код и сообщение", async () => {
    const res = await request(app).get("/app-error");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: "X", message: "m" } });
  });

  it("AppError с details → details в ответе", async () => {
    const res = await request(app).get("/app-error-details");

    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({
      code: "EMAIL_TAKEN",
      message: "Email уже занят",
      details: { field: "email" },
    });
  });

  it("обычный Error → 500 INTERNAL_ERROR без stack и внутреннего текста", async () => {
    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    const res = await request(app).get("/crash");

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(res.body)).not.toContain("secret internal detail");
    expect(JSON.stringify(res.body)).not.toContain("at ");
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it("ошибка в async-обработчике тоже ловится (Express 5)", async () => {
    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    const res = await request(app).get("/async-crash");

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    spy.mockRestore();
  });
});

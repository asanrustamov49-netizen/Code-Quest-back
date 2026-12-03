import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorHandler } from "../src/middlewares/errorHandler";
import { validate } from "../src/middlewares/validate";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.post(
    "/items/:id",
    validate({
      params: z.object({ id: z.coerce.number().int().positive() }),
      body: z.object({ name: z.string().min(1) }),
      query: z.object({ page: z.coerce.number().int().min(1).default(1) }),
    }),
    (req, res) => {
      res.json({ data: { params: req.params, body: req.body, query: req.query } });
    },
  );
  app.use(errorHandler);
  return app;
}

describe("validate", () => {
  const app = buildApp();

  it("валидные данные проходят, лишние поля тела отбрасываются, значения приводятся", async () => {
    const res = await request(app)
      .post("/items/7?page=2")
      .send({ name: "x", extra: "drop me" });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      params: { id: 7 },
      body: { name: "x" },
      query: { page: 2 },
    });
  });

  it("невалидное тело → 400 VALIDATION_ERROR с перечнем полей", async () => {
    const res = await request(app).post("/items/7").send({ name: "" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "body.name" })]),
    );
  });

  it("невалидный параметр пути → 400 VALIDATION_ERROR", async () => {
    const res = await request(app).post("/items/abc").send({ name: "x" });

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "params.id" })]),
    );
  });
});

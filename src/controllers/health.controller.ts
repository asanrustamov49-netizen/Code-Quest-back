import type { RequestHandler } from "express";
import { pingDb, type Db } from "../plugins/db";

/** `GET /health`: API жив и база отвечает → 200; база не ответила за `timeoutMs` → 503. */
export function createHealthController(db: Db, timeoutMs: number): RequestHandler {
  return async (_req, res) => {
    if (await pingDb(db, timeoutMs)) {
      res.json({ data: { status: "ok" } });
      return;
    }
    res.status(503).json({ error: { code: "SERVICE_UNAVAILABLE", message: "База данных недоступна" } });
  };
}

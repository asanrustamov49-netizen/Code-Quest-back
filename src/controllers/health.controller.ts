import type { RequestHandler } from "express";
import { pick } from "../i18n/locale";
import { MSG } from "../i18n/messages";
import { getLocale } from "../middlewares/locale";
import { pingDb, type Db } from "../plugins/db";

/** `GET /health`: API жив и база отвечает → 200; база не ответила за `timeoutMs` → 503. */
export function createHealthController(db: Db, timeoutMs: number): RequestHandler {
  return async (req, res) => {
    if (await pingDb(db, timeoutMs)) {
      res.json({ data: { status: "ok" } });
      return;
    }
    res.status(503).json({ error: { code: "SERVICE_UNAVAILABLE", message: pick(MSG.dbUnavailable, getLocale(req)) } });
  };
}

import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { AppError } from "../utils/AppError";

/**
 * Лимит запросов с одного IP за минуту. Один экземпляр = один счётчик:
 * повесьте его на несколько маршрутов, чтобы они делили лимит.
 *
 * Счётчик в памяти процесса (одного инстанса Render хватает). За прокси Render нужен
 * `app.set("trust proxy", …)` — иначе у всех клиентов будет один IP (B10).
 */
export function createRateLimit(perMinute: number): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: "draft-6", // RateLimit-Limit / -Remaining / -Reset (+ Retry-After при 429)
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new AppError(429, "RATE_LIMITED", "Слишком много попыток. Повторите через минуту"));
    },
  });
}

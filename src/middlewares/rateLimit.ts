import type { Request, RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { AppError } from "../utils/AppError";

export type RateLimitOptions = {
  /** Ключ счётчика. По умолчанию — IP клиента. */
  key?: (req: Request) => string;
  message?: string;
};

/**
 * Лимит запросов за минуту (по умолчанию — с одного IP). Один экземпляр = один счётчик:
 * повесьте его на несколько маршрутов, чтобы они делили лимит.
 *
 * Счётчик в памяти процесса (одного инстанса Render хватает). За прокси Render нужен
 * `app.set("trust proxy", …)` — иначе у всех клиентов будет один IP (B10).
 */
export function createRateLimit(perMinute: number, options: RateLimitOptions = {}): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: "draft-6", // RateLimit-Limit / -Remaining / -Reset (+ Retry-After при 429)
    legacyHeaders: false,
    ...(options.key ? { keyGenerator: options.key } : {}),
    handler: (_req, _res, next) => {
      next(new AppError(429, "RATE_LIMITED", options.message ?? "Слишком много попыток. Повторите через минуту"));
    },
  });
}

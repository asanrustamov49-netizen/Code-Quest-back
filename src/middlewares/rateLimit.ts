import type { Request, RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import type { Localized } from "../i18n/locale";
import { MSG } from "../i18n/messages";
import { AppError } from "../utils/AppError";

export type RateLimitOptions = {
  /** Ключ счётчика. По умолчанию — IP клиента. */
  key?: (req: Request) => string;
  message?: Localized;
};

/**
 * Лимит запросов за минуту (по умолчанию — с одного IP). Один экземпляр = один счётчик:
 * повесьте его на несколько маршрутов, чтобы они делили лимит.
 *
 * Счётчик в памяти процесса (одного инстанса Render хватает). IP клиента за прокси Render
 * Express берёт из X-Forwarded-For по `ApiConfig.trustProxy` (env `TRUST_PROXY`).
 */
export function createRateLimit(perMinute: number, options: RateLimitOptions = {}): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: "draft-6", // RateLimit-Limit / -Remaining / -Reset (+ Retry-After при 429)
    legacyHeaders: false,
    ...(options.key ? { keyGenerator: options.key } : {}),
    handler: (_req, _res, next) => {
      next(new AppError(429, "RATE_LIMITED", options.message ?? MSG.rateLimited));
    },
  });
}

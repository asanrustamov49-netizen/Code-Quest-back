import type { Request, RequestHandler } from "express";
import { DEFAULT_LOCALE, parseAcceptLanguage, type Locale } from "../i18n/locale";

/**
 * Язык запроса из `Accept-Language` (ky / ru / en, иначе ru) → `req.locale`.
 * Стоит до `express.json()` и rate limit: их ошибки тоже переводятся.
 */
export const localeMiddleware: RequestHandler = (req, res, next) => {
  req.locale = parseAcceptLanguage(req.get("accept-language"));
  res.vary("Accept-Language");
  res.setHeader("Content-Language", req.locale);
  next();
};

/** Язык запроса; без middleware (маленькие приложения в тестах) — `ru`. */
export function getLocale(req: Request): Locale {
  return req.locale ?? DEFAULT_LOCALE;
}

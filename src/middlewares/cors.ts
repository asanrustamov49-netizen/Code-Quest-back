import cors from "cors";
import type { RequestHandler } from "express";

/**
 * CORS только для origins из allowlist (точное совпадение).
 * - wildcard `*` не используется никогда;
 * - credentials выключены: авторизация — Bearer-токен в заголовке, cookies нет;
 * - чужой origin получает обычный ответ без CORS-заголовков (браузер сам его заблокирует);
 * - запросы без заголовка Origin (curl, мобильное приложение) проходят как обычно.
 */
export function createCors(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);

  const corsHandler = cors({
    origin: (origin, callback) => callback(null, origin !== undefined && allowed.has(origin)),
    credentials: false,
    methods: ["GET", "POST", "PATCH", "DELETE"],
    // Accept-Language и так CORS-safelisted; в списке — на случай нестандартного значения.
    allowedHeaders: ["Content-Type", "Authorization", "Accept-Language"],
    maxAge: 600,
    optionsSuccessStatus: 204,
  });

  return (req, res, next) => {
    // Ответ зависит от Origin всегда (есть заголовки или нет) — сообщаем это кэшам.
    res.vary("Origin");
    corsHandler(req, res, next);
  };
}

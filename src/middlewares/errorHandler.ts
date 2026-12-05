import type { ErrorRequestHandler } from "express";
import { pick } from "../i18n/locale";
import { MSG } from "../i18n/messages";
import { logger } from "../plugins/logger";
import { AppError } from "../utils/AppError";
import { getLocale } from "./locale";

/** Ошибки express.json() (body-parser) приходят с полем `type`. */
function getBodyParserErrorType(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "type" in err && typeof err.type === "string") {
    return err.type;
  }
  return undefined;
}

/** Сообщение ошибки — на языке запроса (`Accept-Language`, `middlewares/locale.ts`). */
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const locale = getLocale(req);

  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.messageFor(locale),
        ...(err.details !== undefined && { details: err.details }),
      },
    });
    return;
  }

  const bodyErrorType = getBodyParserErrorType(err);
  if (bodyErrorType === "entity.parse.failed") {
    res.status(400).json({ error: { code: "INVALID_JSON", message: pick(MSG.invalidJson, locale) } });
    return;
  }
  if (bodyErrorType === "entity.too.large") {
    res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: pick(MSG.payloadTooLarge, locale) } });
    return;
  }

  // Неожиданная ошибка: подробности — только в лог, клиенту — общее сообщение.
  logger.error("Необработанная ошибка", {
    method: req.method,
    path: req.path,
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });

  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: pick(MSG.internal, locale) } });
};

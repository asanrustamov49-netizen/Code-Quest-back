import type { Request, RequestHandler } from "express";
import type { ZodType } from "zod";
import { validationError, zodParseOptions } from "../i18n/zod";
import { getLocale } from "./locale";

type RequestSchemas = {
  params?: ZodType;
  query?: ZodType;
  body?: ZodType;
};

const PARTS = ["params", "query", "body"] as const;

/**
 * Проверяет params/query/body по zod-схемам и подменяет их разобранными значениями.
 * При ошибке — 400 VALIDATION_ERROR со списком `{ path, message }` на языке запроса.
 */
export function validate(schemas: RequestSchemas): RequestHandler {
  return (req, _res, next) => {
    const locale = getLocale(req);
    const issues: { path: readonly PropertyKey[]; message: string }[] = [];

    for (const part of PARTS) {
      const schema = schemas[part];
      if (!schema) continue;

      const result = schema.safeParse(req[part], zodParseOptions(locale));
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({ path: [part, ...issue.path], message: issue.message });
        }
        continue;
      }

      setRequestPart(req, part, result.data);
    }

    if (issues.length > 0) {
      throw validationError([], issues, locale);
    }

    next();
  };
}

function setRequestPart(req: Request, part: (typeof PARTS)[number], value: unknown): void {
  if (part === "query") {
    // В Express 5 req.query — геттер, обычное присваивание бросает ошибку.
    Object.defineProperty(req, "query", { value, writable: true, configurable: true, enumerable: true });
  } else if (part === "params") {
    req.params = value as Request["params"];
  } else {
    req.body = value;
  }
}

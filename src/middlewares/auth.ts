import type { Request, RequestHandler } from "express";
import { verifyAccessToken } from "../plugins/jwt";
import type { AuthUser } from "../types/auth";
import { MSG } from "../i18n/messages";
import { AppError } from "../utils/AppError";

function unauthorized(): AppError {
  return new AppError(401, "UNAUTHORIZED", MSG.unauthorized);
}

/**
 * Проверяет `Authorization: Bearer <JWT>` и что пользователь из токена существует.
 * Причину отказа (нет токена, подпись, срок, удалённый пользователь) клиенту не раскрываем.
 */
export function createRequireAuth(jwtSecret: string, userExists: (id: string) => Promise<boolean>): RequestHandler {
  return async (req, _res, next) => {
    const match = /^Bearer (\S+)$/.exec(req.get("authorization") ?? "");
    const userId = match ? verifyAccessToken(match[1]!, jwtSecret) : null;
    if (!userId || !(await userExists(userId))) {
      throw unauthorized();
    }
    req.user = { id: userId };
    next();
  };
}

/** Пользователь за `requireAuth`. Без него — 401 (ошибка подключения middleware не должна давать доступ). */
export function getAuthUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

import jwt from "jsonwebtoken";
import type { JwtExpiresIn } from "../config/env";

export type JwtConfig = { secret: string; expiresIn: JwtExpiresIn };

/** Токен доступа: HS256, `sub` = id пользователя. Других данных в токене нет. */
export function signAccessToken(userId: string, config: JwtConfig): string {
  return jwt.sign({}, config.secret, { algorithm: "HS256", subject: userId, expiresIn: config.expiresIn });
}

/**
 * Возвращает `sub` валидного токена или null (подпись, срок, алгоритм).
 * Алгоритм зафиксирован: токены с `alg: none` или другим алгоритмом отклоняются.
 */
export function verifyAccessToken(token: string, secret: string): string | null {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (typeof payload === "object" && typeof payload.sub === "string" && payload.sub !== "") {
      return payload.sub;
    }
    return null;
  } catch {
    return null;
  }
}

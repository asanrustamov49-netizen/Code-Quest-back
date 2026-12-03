import bcrypt from "bcryptjs";

/** Стоимость bcrypt по умолчанию (~50–100 мс на хеш). В тестах передаётся меньше. */
export const DEFAULT_BCRYPT_ROUNDS = 10;

/** bcrypt учитывает только первые 72 байта пароля — длиннее отклоняем на валидации. */
export const MAX_PASSWORD_BYTES = 72;

export function passwordByteLength(password: string): number {
  return Buffer.byteLength(password, "utf8");
}

/** Асинхронный хеш: не блокирует event loop. */
export function hashPassword(password: string, rounds: number = DEFAULT_BCRYPT_ROUNDS): Promise<string> {
  return bcrypt.hash(password, rounds);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

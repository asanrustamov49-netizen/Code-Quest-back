import type { Db } from "../src/plugins/db";
import { DEFAULT_BCRYPT_ROUNDS, hashPassword, verifyPassword } from "../src/plugins/password";

export const DEMO_USER_EMAIL = "demo@codequest.dev";
export const DEMO_USER_NAME = "Демо-ученик";
export const ADMIN_USER_EMAIL = "admin@codequest.dev";
export const ADMIN_USER_NAME = "Администратор";

type SeedAccount = { email: string; name: string; role: "student" | "admin" };

export type DemoUserResult = "created" | "updated" | "unchanged";

/**
 * Демо-аккаунт для показа жюри. Идемпотентно (upsert по email):
 * - нет пользователя → создаётся вместе с профилем и статистикой;
 * - есть → меняется только хеш, и только если пароль другой; id и прогресс сохраняются;
 * - недостающие профиль/статистика досоздаются (on conflict do nothing).
 * Хеш — тем же bcrypt, что и при регистрации. Другие пользователи не затрагиваются.
 */
export function seedDemoUser(db: Db, password: string, rounds: number = DEFAULT_BCRYPT_ROUNDS): Promise<DemoUserResult> {
  return seedAccount(db, { email: DEMO_USER_EMAIL, name: DEMO_USER_NAME, role: "student" }, password, rounds);
}

/**
 * Администратор для показа админки (миграция 012). Те же правила, что у демо-аккаунта, плюс
 * роль: она ставится только здесь, владельцем БД, — через API роль не меняется.
 */
export function seedAdminUser(db: Db, password: string, rounds: number = DEFAULT_BCRYPT_ROUNDS): Promise<DemoUserResult> {
  return seedAccount(db, { email: ADMIN_USER_EMAIL, name: ADMIN_USER_NAME, role: "admin" }, password, rounds);
}

async function seedAccount(db: Db, account: SeedAccount, password: string, rounds: number): Promise<DemoUserResult> {
  return db.withTransaction(async (client) => {
    const existing = await client.query<{ id: string; password_hash: string }>(
      "select id, password_hash from users where email = $1 for update",
      [account.email],
    );

    let userId: string;
    let result: DemoUserResult;
    const row = existing.rows[0];
    if (!row) {
      const inserted = await client.query<{ id: string }>(
        "insert into users (email, password_hash, name) values ($1, $2, $3) returning id",
        [account.email, await hashPassword(password, rounds), account.name],
      );
      userId = inserted.rows[0]!.id;
      result = "created";
    } else if (await verifyPassword(password, row.password_hash)) {
      userId = row.id;
      result = "unchanged";
    } else {
      await client.query("update users set password_hash = $2 where id = $1", [row.id, await hashPassword(password, rounds)]);
      userId = row.id;
      result = "updated";
    }

    // Роль — всегда как у аккаунта: демо-ученик не станет администратором и наоборот.
    await client.query("update users set role = $2 where id = $1 and role <> $2", [userId, account.role]);
    await client.query("insert into user_profiles (user_id) values ($1) on conflict (user_id) do nothing", [userId]);
    await client.query("insert into user_stats (user_id) values ($1) on conflict (user_id) do nothing", [userId]);
    return result;
  });
}

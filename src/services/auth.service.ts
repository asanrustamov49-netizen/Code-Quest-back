import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { JwtExpiresIn } from "../config/env";
import { MSG } from "../i18n/messages";
import type { Db } from "../plugins/db";
import { signAccessToken } from "../plugins/jwt";
import { DEFAULT_BCRYPT_ROUNDS, hashPassword, MAX_PASSWORD_BYTES, passwordByteLength, verifyPassword } from "../plugins/password";
import type { LoginInput, RegisterInput, UpdateMeInput } from "../schemas/auth.schema";
import type { AuthResult, Me, PublicUser, UserRole } from "../types/auth";
import { AppError } from "../utils/AppError";
import { effectiveStreak, localDate, type Clock } from "./gamification.service";

export type AuthServiceConfig = {
  jwtSecret: string;
  jwtExpiresIn: JwtExpiresIn;
  bcryptRounds?: number;
};

export type AuthService = ReturnType<typeof createAuthService>;

const UNIQUE_VIOLATION = "23505";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type UserRow = { id: string; email: string; name: string; created_at: Date };

const USER_COLUMNS = "id, email, name, created_at";

function toPublicUser(row: UserRow): PublicUser {
  return { id: row.id, email: row.email, name: row.name, createdAt: row.created_at.toISOString() };
}

function invalidCredentials(): AppError {
  return new AppError(401, "INVALID_CREDENTIALS", MSG.invalidCredentials);
}

export function createAuthService(db: Db, config: AuthServiceConfig, clock: Clock = () => new Date()) {
  const rounds = config.bcryptRounds ?? DEFAULT_BCRYPT_ROUNDS;
  const jwtConfig = { secret: config.jwtSecret, expiresIn: config.jwtExpiresIn };

  // Для неизвестного email всё равно выполняем bcrypt.compare — время ответа не выдаёт,
  // зарегистрирован ли адрес.
  let dummyHash: Promise<string> | undefined;
  const getDummyHash = () => (dummyHash ??= hashPassword("codequest-dummy-password", rounds));

  function issue(user: PublicUser): AuthResult {
    return { token: signAccessToken(user.id, jwtConfig), user };
  }

  async function register(input: RegisterInput): Promise<AuthResult> {
    const passwordHash = await hashPassword(input.password, rounds);
    // id создаём заранее: политика RLS разрешает вставить только строку с id из app.user_id.
    const userId = randomUUID();
    try {
      const user = await db.withUserContext(userId, async (client: PoolClient) => {
        const { rows } = await client.query<UserRow>(
          `insert into users (id, email, password_hash, name) values ($1, $2, $3, $4) returning ${USER_COLUMNS}`,
          [userId, input.email, passwordHash, input.name],
        );
        const row = rows[0]!;
        await client.query("insert into user_profiles (user_id) values ($1)", [row.id]);
        await client.query("insert into user_stats (user_id) values ($1)", [row.id]);
        return toPublicUser(row);
      });
      return issue(user);
    } catch (error) {
      if ((error as { code?: unknown }).code === UNIQUE_VIOLATION) {
        throw new AppError(409, "EMAIL_TAKEN", MSG.emailTaken);
      }
      throw error;
    }
  }

  async function login(input: LoginInput): Promise<AuthResult> {
    // Пользователь ещё не известен: роль приложения его строку не видит, поэтому поиск —
    // через SECURITY DEFINER-функцию auth_user_by_email (миграция 003).
    const row = await db.withUserContext(null, async (client) => {
      const { rows } = await client.query<UserRow & { password_hash: string }>(
        `select ${USER_COLUMNS}, password_hash from auth_user_by_email($1)`,
        [input.email],
      );
      return rows[0];
    });
    const tooLong = passwordByteLength(input.password) > MAX_PASSWORD_BYTES;
    const matches = await verifyPassword(input.password, row?.password_hash ?? (await getDummyHash()));
    if (!row || tooLong || !matches) {
      throw invalidCredentials();
    }
    return issue(toPublicUser(row));
  }

  /** true, если пользователь с таким id существует. Не-uuid → false (а не ошибка БД). */
  async function userExists(userId: string): Promise<boolean> {
    if (!UUID_RE.test(userId)) return false;
    return db.withUserContext(userId, async (client) => {
      const { rowCount } = await client.query("select 1 from users where id = $1", [userId]);
      return (rowCount ?? 0) > 0;
    });
  }

  async function getMe(userId: string): Promise<Me | null> {
    const { rows } = await db.withUserContext(userId, (client) => client.query<
      UserRow & {
        role: UserRole;
        avatar: string | null;
        locale: string;
        timezone: string;
        daily_goal_xp: number;
        xp: number;
        level: number;
        streak_current: number;
        streak_best: number;
        last_active_date: string | null;
      }
    >(
      `select u.id, u.email, u.name, u.created_at, u.role,
              p.avatar, p.locale, p.timezone, p.daily_goal_xp,
              s.xp, s.level, s.streak_current, s.streak_best,
              to_char(s.last_active_date, 'YYYY-MM-DD') as last_active_date
         from users u
         join user_profiles p on p.user_id = u.id
         join user_stats s on s.user_id = u.id
        where u.id = $1`,
      [userId],
    ));
    const row = rows[0];
    if (!row) return null;
    return {
      user: { ...toPublicUser(row), role: row.role },
      profile: { avatar: row.avatar, locale: row.locale, timezone: row.timezone, dailyGoalXp: row.daily_goal_xp },
      stats: {
        xp: row.xp,
        level: row.level,
        // Как в GET /stats: прерванная серия показывается как 0.
        streakCurrent: effectiveStreak(row.streak_current, row.last_active_date, localDate(clock(), row.timezone)),
        streakBest: row.streak_best,
        lastActiveDate: row.last_active_date,
      },
    };
  }

  async function updateMe(userId: string, input: UpdateMeInput): Promise<Me | null> {
    const found = await db.withUserContext(userId, async (client: PoolClient) => {
      if (input.name !== undefined) {
        const { rowCount } = await client.query("update users set name = $2 where id = $1", [userId, input.name]);
        if (!rowCount) return false;
      }

      // Каждое поле профиля обновляется, только если передано: undefined → оставить как есть.
      const sets: string[] = [];
      const params: unknown[] = [userId];
      const add = (column: string, value: unknown) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (input.avatar !== undefined) add("avatar", input.avatar);
      if (input.timezone !== undefined) add("timezone", input.timezone);
      if (input.dailyGoalXp !== undefined) add("daily_goal_xp", input.dailyGoalXp);
      if (input.locale !== undefined) add("locale", input.locale);

      const { rowCount } = await client.query(
        `update user_profiles set ${[...sets, "updated_at = now()"].join(", ")} where user_id = $1`,
        params,
      );
      return (rowCount ?? 0) > 0;
    });
    return found ? getMe(userId) : null;
  }

  return { register, login, userExists, getMe, updateMe };
}

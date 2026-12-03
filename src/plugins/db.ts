import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import { logger } from "./logger";

export type Db = {
  /** Параметризованный запрос через пул. Значения — только через `params`, не через конкатенацию строк. */
  query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  /** BEGIN → fn(client) → COMMIT; при любой ошибке — ROLLBACK и проброс исходной ошибки. */
  withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T>;
  /**
   * Транзакция под ролью приложения (`codequest_app`, RLS-политики миграции 003): первым запросом
   * переключает роль и записывает id пользователя в `app.user_id` — только на эту транзакцию.
   * `null` — запрос без пользователя (вход, регистрация до создания строки).
   * **Все запросы API к пользовательским данным и контенту — только через этот метод.**
   */
  withUserContext<T>(userId: string | null, fn: (client: PoolClient) => Promise<T>): Promise<T>;
  /** Закрывает пул. Повторный вызов безопасен. */
  close(): Promise<void>;
};

export type DbOptions = {
  /** Максимум соединений в пуле (по умолчанию 10). */
  max?: number;
  /** Сколько ждать установки соединения, мс (по умолчанию 5000). */
  connectionTimeoutMs?: number;
  /**
   * Сколько ждать ответа на один запрос, мс (по умолчанию 15000). Таймаут на стороне клиента `pg`,
   * поэтому работает и через pooler Supabase (серверный statement_timeout не задаём).
   */
  queryTimeoutMs?: number;
};

/** Параметр сессии PostgreSQL, где лежит id текущего пользователя (читать: current_setting('app.user_id', true)). */
export const USER_CONTEXT_SETTING = "app.user_id";

/** Роль приложения (миграция 003): не владелец таблиц, без BYPASSRLS — к ней применяется RLS. */
export const APP_DB_ROLE = "codequest_app";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ошибка подключения к PostgreSQL с понятным сообщением (без строки подключения и пароля). */
export class DbConnectionError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DbConnectionError";
  }
}

/**
 * Создаёт пул соединений. Глобального пула нет: его создаёт `index.ts` (или тест)
 * и передаёт туда, где он нужен, а при остановке закрывает через `close()`.
 */
export function createDb(databaseUrl: string, options: DbOptions = {}): Db {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: options.max ?? 10,
    connectionTimeoutMillis: options.connectionTimeoutMs ?? 5000,
    query_timeout: options.queryTimeoutMs ?? 15_000,
    idleTimeoutMillis: 30_000,
  });

  // Без обработчика обрыв простаивающего соединения уронил бы процесс.
  pool.on("error", (error) => {
    logger.error("Ошибка соединения с базой данных", { reason: describeDbError(error) });
  });

  let closing: Promise<void> | undefined;

const withTransaction: Db["withTransaction"] = async (fn) => {
    const client = await pool.connect();
    let broken = false;
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Соединение в неизвестном состоянии — не возвращаем его в пул.
        broken = true;
      }
      throw error;
    } finally {
      client.release(broken);
    }
  };

  return {
    query: (text, params) => pool.query(text, params),

    withTransaction,

    async withUserContext(userId, fn) {
      if (userId !== null && !UUID_RE.test(userId)) {
        throw new Error("withUserContext: userId должен быть uuid или null");
      }
      return withTransaction(async (client) => {
        // Отдельным первым запросом: смена роли действует со СЛЕДУЮЩЕГО запроса (в том же запросе
        // RLS ещё не применяется). is_local = true: роль и id живут до COMMIT/ROLLBACK и не переходят
        // к следующему запросу на этом соединении; подходит и для transaction pooler.
        // set_config вместо SET LOCAL — потому что SET не принимает параметров.
        await client.query("select set_config('role', $1, true), set_config($2, $3, true)", [
          APP_DB_ROLE,
          USER_CONTEXT_SETTING,
          userId ?? "",
        ]);
        return fn(client);
      });
    },

    close() {
      closing ??= pool.end();
      return closing;
    },
  };
}

/** Проверяет, что база доступна. Бросает DbConnectionError с объяснением причины. */
export async function checkDbConnection(db: Db): Promise<void> {
  try {
    await db.query("select 1");
  } catch (error) {
    throw new DbConnectionError(`Нет подключения к PostgreSQL: ${describeDbError(error)}`, { cause: error });
  }
}

/**
 * Быстрая проверка для `/health`: true, если `select 1` успел ответить за `timeoutMs`.
 * Не бросает. Таймаут свой, короче таймаута подключения пула (5 с).
 */
export async function pingDb(db: Db, timeoutMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    const query = db.query("select 1").then(
      () => true,
      () => false,
    );
    return await Promise.race([query, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

type ErrorLike ={ code?: unknown; message?: unknown; address?: unknown; port?: unknown; hostname?: unknown };

/** Переводит ошибку pg / сети в понятное сообщение. Строку подключения не раскрывает. */
export function describeDbError(error: unknown): string {
  const err = firstNetworkError(error);
  const code = typeof err.code === "string" ? err.code : undefined;
  const message = typeof err.message === "string" ? err.message : String(error);

  switch (code) {
    case "ECONNREFUSED":
      return `сервер ${formatAddress(err)} не принимает подключения — проверьте, что PostgreSQL запущен и DATABASE_URL верна`;
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return `хост ${String(err.hostname ?? "")} не найден — проверьте адрес в DATABASE_URL`;
    case "ETIMEDOUT":
      return "истекло время ожидания подключения — сервер недоступен или блокируется сетью";
    case "28P01":
    case "28000":
      return "неверный логин или пароль в DATABASE_URL";
    case "3D000":
      return "указанной базы данных не существует — проверьте имя базы в DATABASE_URL";
    case "42P01":
      return `${message} — схема не создана, сначала выполните npm run migrate`;
    case "57P01":
    case "57P03":
      return "сервер БД разорвал соединение или ещё не готов принимать подключения";
  }

  if (/timeout/i.test(message)) {
    return "истекло время ожидания подключения — сервер недоступен или блокируется сетью";
  }
  return message;
}

/** Node при подключении к localhost пробует ::1 и 127.0.0.1 и возвращает AggregateError. */
function firstNetworkError(error: unknown): ErrorLike {
  if (error instanceof AggregateError && error.errors.length > 0) {
    const inner = error.errors[0] as ErrorLike;
    return { ...inner, code: inner.code ?? (error as ErrorLike).code };
  }
  return typeof error === "object" && error !== null ? (error as ErrorLike) : { message: String(error) };
}

function formatAddress(err: ErrorLike): string {
  if (typeof err.address === "string" && err.port !== undefined) {
    return `${err.address}:${String(err.port)}`;
  }
  return "PostgreSQL";
}

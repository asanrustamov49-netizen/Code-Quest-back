import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

/**
 * Защита `npm run migrate:down` от случайного запуска на боевой базе.
 * Откат миграции удаляет таблицы и данные, поэтому он запрещён, если:
 * - NODE_ENV=production, или
 * - DATABASE_URL указывает на Supabase (*.supabase.co / *.supabase.com) — это наша production-БД.
 *
 * Значения NODE_ENV / DATABASE_URL берутся так же, как их увидит node-pg-migrate:
 * окружение команды, а при отсутствии — файл .env.
 *
 * Разрешение — только явное и временное: ALLOW_PRODUCTION_MIGRATE_DOWN=yes в окружении
 * самой команды. В .env этот флаг запрещён: если он там есть (с любым значением),
 * откат отменяется, чтобы разрешение не стало постоянным.
 *
 * Скрипт только проверяет условия и к базе не подключается; откат выполняет
 * node-pg-migrate следующей командой в `&&`. API этот флаг не читает.
 */
const ALLOW_FLAG = "ALLOW_PRODUCTION_MIGRATE_DOWN";

type GuardEnv = Partial<Record<"NODE_ENV" | "DATABASE_URL" | typeof ALLOW_FLAG, string>>;

export type GuardResult = { allowed: true; override?: true } | { allowed: false; reason: string };

const SUPABASE_HOST_SUFFIXES = [".supabase.co", ".supabase.com"];

/**
 * @param processEnv окружение команды (process.env)
 * @param fileEnv    содержимое .env (если файла нет — пустой объект)
 */
export function checkMigrateDownAllowed(processEnv: GuardEnv, fileEnv: GuardEnv = {}): GuardResult {
  if (fileEnv[ALLOW_FLAG] !== undefined) {
    return {
      allowed: false,
      reason: `${ALLOW_FLAG} найден в .env — постоянное разрешение отката запрещено, удалите его из .env`,
    };
  }

  const nodeEnv = processEnv.NODE_ENV ?? fileEnv.NODE_ENV;
  const databaseUrl = processEnv.DATABASE_URL ?? fileEnv.DATABASE_URL;

  let risk: string | undefined;
  if (nodeEnv === "production") risk = "NODE_ENV=production";
  else if (isSupabaseUrl(databaseUrl)) risk = "DATABASE_URL указывает на Supabase (production-БД)";

  if (!risk) return { allowed: true };
  if (processEnv[ALLOW_FLAG] === "yes") return { allowed: true, override: true };
  return { allowed: false, reason: risk };
}

function isSupabaseUrl(databaseUrl: string | undefined): boolean {
  if (!databaseUrl) return false;
  let hostname: string;
  try {
    hostname = new URL(databaseUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  return SUPABASE_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
}

function readDotEnv(file: string): GuardEnv {
  if (!existsSync(file)) return {};
  return parseEnv(readFileSync(file, "utf8")) as GuardEnv;
}

if (require.main === module) {
  const result = checkMigrateDownAllowed(process.env, readDotEnv(path.resolve(".env")));
  if (!result.allowed) {
    console.error(
      `migrate:down отменён: ${result.reason}. Откат удаляет таблицы и данные. ` +
        `Осознанный откат production — только с ${ALLOW_FLAG}=yes в окружении этой команды (не в .env).`,
    );
    process.exit(1);
  }
  if (result.override) {
    console.error(`ВНИМАНИЕ: откат production-базы разрешён через ${ALLOW_FLAG}=yes. Таблицы и данные будут удалены.`);
  }
}

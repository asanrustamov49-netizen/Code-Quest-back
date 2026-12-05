import { z } from "zod";

/** Origin фронтенда для локальной разработки. Используется только вне production. */
const DEV_DEFAULT_CORS_ORIGIN = "http://localhost:3000";

/** Точный origin: http(s)://host[:port] без пути, query, fragment и завершающего слеша. */
function isExactOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.origin === value;
  } catch {
    return false;
  }
}

const corsOriginsSchema = z
  .string()
  .transform((value) => value.split(",").map((origin) => origin.trim()))
  .superRefine((origins, ctx) => {
    for (const origin of origins) {
      if (origin === "") {
        ctx.addIssue({ code: "custom", message: "пустой элемент списка" });
      } else if (origin === "*") {
        ctx.addIssue({ code: "custom", message: "wildcard * запрещён — перечислите origins явно" });
      } else if (!isExactOrigin(origin)) {
        ctx.addIssue({
          code: "custom",
          message: `"${origin}" — не origin: нужен вид https://host[:port] без пути, query, # и / в конце`,
        });
      }
    }
  });

// Значение DATABASE_URL в сообщения об ошибках не попадает: в нём пароль.
const databaseUrlSchema = z
  .string({ error: "обязательна (строка подключения PostgreSQL)" })
  .refine((value) => /^postgres(ql)?:\/\/.+/.test(value), {
    message: "должна начинаться с postgres:// или postgresql://",
  });

/** Срок жизни JWT: положительное целое + s/m/h/d (`15m`, `12h`, `7d`). */
export type JwtExpiresIn = `${number}${"s" | "m" | "h" | "d"}`;

const jwtExpiresInSchema = z
  .string()
  .regex(/^[1-9]\d*[smhd]$/, { message: "формат: число и единица s/m/h/d, например 7d или 12h" })
  .transform((value) => value as JwtExpiresIn);

/** Пустая строка или пробелы — как будто переменная не задана. */
const optionalString = z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? undefined : value), z.string().optional());

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    // Строка владельца таблиц (миграции, seed). API она нужна, только если не задана APP_DATABASE_URL.
    DATABASE_URL: databaseUrlSchema.optional(),
    // Подключение API ролью приложения (LOGIN-роль, член codequest_app). Обязательна в production.
    APP_DATABASE_URL: databaseUrlSchema.optional(),
    CORS_ORIGINS: corsOriginsSchema.optional(),
    // Значение секрета в сообщения об ошибках не попадает.
    JWT_SECRET: z
      .string({ error: "обязательна (секрет для подписи JWT, от 32 символов)" })
      .min(32, { message: "слишком короткая: нужно от 32 символов" }),
    JWT_EXPIRES_IN: jwtExpiresInSchema.default("7d"),
    // Сколько прокси стоит перед API (Express `trust proxy`): по нему берётся IP клиента из
    // X-Forwarded-For для rate limit. 0 — не доверять заголовку (локально). На Render — 1.
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).optional(),
    // Ключи AI для наставника, все необязательны. Заданные выстраиваются в цепочку Groq → Gemini →
    // Claude с переключением при лимите или сбое (plugins/aiProviders.ts); нет ни одного — офлайн-режим.
    // Значения в сообщения об ошибках не попадают. *_MODEL — заменить модель, если провайдер её сменил.
    ANTHROPIC_API_KEY: optionalString,
    GROQ_API_KEY: optionalString,
    GEMINI_API_KEY: optionalString,
    GROQ_MODEL: optionalString,
    GEMINI_MODEL: optionalString,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && env.CORS_ORIGINS === undefined) {
      ctx.addIssue({ code: "custom", path: ["CORS_ORIGINS"], message: "обязательна в production" });
    }
    if (env.NODE_ENV === "production" && env.TRUST_PROXY === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["TRUST_PROXY"],
        message: "обязательна в production: число прокси перед API (на Render — 1), иначе rate limit видит один IP на всех",
      });
    }
    if (env.NODE_ENV === "production" && env.APP_DATABASE_URL === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["APP_DATABASE_URL"],
        message: "обязательна в production: API подключается ролью приложения, а не владельцем таблиц",
      });
    } else if (env.APP_DATABASE_URL === undefined && env.DATABASE_URL === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message: "обязательна (строка подключения PostgreSQL), если не задана APP_DATABASE_URL",
      });
    }
  })
  .transform((env) => ({
    ...env,
    CORS_ORIGINS: env.CORS_ORIGINS ?? [DEV_DEFAULT_CORS_ORIGIN],
    TRUST_PROXY: env.TRUST_PROXY ?? 0,
    // Вне production без отдельной строки API идёт по строке владельца; RLS всё равно действует,
    // потому что db.withUserContext переключает роль в codequest_app на каждую транзакцию.
    APP_DATABASE_URL: (env.APP_DATABASE_URL ?? env.DATABASE_URL) as string,
  }));

export type Env = z.infer<typeof envSchema>;

/**
 * Переменные для `npm run seed`. Отдельная схема: seed не поднимает HTTP-сервер,
 * поэтому JWT_SECRET и CORS_ORIGINS ему не нужны (даже в production).
 */
const seedEnvSchema = z.object({
  DATABASE_URL: databaseUrlSchema,
  // Пароль демо-аккаунта. Не задан (или пустой) — демо-аккаунт не создаётся.
  DEMO_USER_PASSWORD: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(8, { message: "от 8 символов" }).optional(),
  ),
  // Пароль администратора admin@codequest.dev (роль admin, миграция 012). Не задан — не создаётся.
  ADMIN_USER_PASSWORD: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(8, { message: "от 8 символов" }).optional(),
  ),
});

export type SeedEnv = z.infer<typeof seedEnvSchema>;

/** Проверяет переменные окружения API. Бросает понятную ошибку, если что-то не так. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  return parseWith(envSchema, source);
}

/** Проверяет переменные окружения для `npm run seed`. */
export function parseSeedEnv(source: Record<string, string | undefined>): SeedEnv {
  return parseWith(seedEnvSchema, source);
}

function parseWith<T extends z.ZodType>(schema: T, source: Record<string, string | undefined>): z.output<T> {
  const result = schema.safeParse(source);

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Некорректные переменные окружения — ${problems}`);
  }

  return result.data;
}

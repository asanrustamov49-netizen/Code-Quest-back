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

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DATABASE_URL: databaseUrlSchema,
    CORS_ORIGINS: corsOriginsSchema.optional(),
    // Значение секрета в сообщения об ошибках не попадает.
    JWT_SECRET: z
      .string({ error: "обязательна (секрет для подписи JWT, от 32 символов)" })
      .min(32, { message: "слишком короткая: нужно от 32 символов" }),
    JWT_EXPIRES_IN: jwtExpiresInSchema.default("7d"),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && env.CORS_ORIGINS === undefined) {
      ctx.addIssue({ code: "custom", path: ["CORS_ORIGINS"], message: "обязательна в production" });
    }
  })
  .transform((env) => ({
    ...env,
    CORS_ORIGINS: env.CORS_ORIGINS ?? [DEV_DEFAULT_CORS_ORIGIN],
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

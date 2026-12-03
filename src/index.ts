import { parseEnv } from "./config/env";
import { createApi } from "./createApi";
import { buildMentorAi } from "./plugins/aiProviders";
import { checkDbConnection, createDb } from "./plugins/db";
import { logger } from "./plugins/logger";

/** Сколько ждать завершения текущих запросов при остановке, прежде чем выйти принудительно. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

async function main(): Promise<void> {
  const env = parseEnv(process.env);
  const db = createDb(env.APP_DATABASE_URL);

  // Без базы API бесполезен — падаем сразу с понятной причиной, а не на первом запросе.
  try {
    await checkDbConnection(db);
  } catch (error) {
    logger.error("API не запущен", { reason: (error as Error).message });
    await db.close();
    process.exit(1);
  }

  const mentor = buildMentorAi({
    groqApiKey: env.GROQ_API_KEY,
    geminiApiKey: env.GEMINI_API_KEY,
    anthropicApiKey: env.ANTHROPIC_API_KEY,
    groqModel: env.GROQ_MODEL,
    geminiModel: env.GEMINI_MODEL,
  });
  const app = createApi({
    corsOrigins: env.CORS_ORIGINS,
    db,
    auth: { jwtSecret: env.JWT_SECRET, jwtExpiresIn: env.JWT_EXPIRES_IN },
    trustProxy: env.TRUST_PROXY,
    ...(mentor.ai ? { ai: mentor.ai } : {}),
  });
  logger.info(
    mentor.providers.length > 0
      ? `AI Mentor: провайдеры по порядку — ${mentor.providers.join(" → ")} → офлайн-режим`
      : "AI Mentor: ключей AI нет — офлайн-режим (заранее написанные подсказки, разбор ошибок, теория урока)",
  );

  const server = app.listen(env.PORT, (error?: Error) => {
    if (error) {
      logger.error("Не удалось запустить сервер", { port: env.PORT, error: error.message });
      void db.close().finally(() => process.exit(1));
      return;
    }
    logger.info("CodeQuest API запущен", { port: env.PORT, env: env.NODE_ENV });
  });

  // Render присылает SIGTERM при перезапуске, Ctrl+C в терминале — SIGINT.
  // Даём завершиться текущим запросам, затем закрываем пул соединений с БД.
  // Если что-то держит соединения дольше SHUTDOWN_TIMEOUT_MS — выходим принудительно.
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Получен ${signal}, останавливаем сервер`);

    const forceExit = setTimeout(() => {
      logger.error("Остановка заняла слишком долго — выходим принудительно", { timeoutMs: SHUTDOWN_TIMEOUT_MS });
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    server.close(() => {
      db.close()
        .catch((error: unknown) => logger.error("Ошибка при закрытии пула БД", { reason: String(error) }))
        .finally(() => process.exit(0));
    });
    // Keep-alive соединения без активных запросов иначе держат server.close() до своего таймаута.
    server.closeIdleConnections();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((error: unknown) => {
  logger.error("API не запущен", { reason: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});

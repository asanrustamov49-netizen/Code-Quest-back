import "./config/zod";
import express, { type Express } from "express";
import helmet from "helmet";
import type { JwtExpiresIn } from "./config/env";
import { MSG } from "./i18n/messages";
import { createCors } from "./middlewares/cors";
import { localeMiddleware } from "./middlewares/locale";
import { errorHandler } from "./middlewares/errorHandler";
import { createRequireAuth, getAuthUser } from "./middlewares/auth";
import { notFound } from "./middlewares/notFound";
import { createRateLimit } from "./middlewares/rateLimit";
import type { AiClient } from "./plugins/ai";
import type { Db } from "./plugins/db";
import { createSandbox, type Sandbox } from "./plugins/sandbox";
import { createAdminRouter } from "./routes/admin.routes";
import { createAchievementsRouter, createStatsRouter } from "./routes/stats.routes";
import { createArenaRouter } from "./routes/arena.routes";
import { createAuthRouter } from "./routes/auth.routes";
import { createDocsRouter } from "./routes/docs.routes";
import { createCoursesRouter } from "./routes/courses.routes";
import { createExercisesRouter } from "./routes/exercises.routes";
import { createHealthRouter } from "./routes/health.routes";
import { createLessonsRouter } from "./routes/lessons.routes";
import { createMentorRouter } from "./routes/mentor.routes";
import { createProgressRouter } from "./routes/progress.routes";
import { createProjectsRouter } from "./routes/projects.routes";
import { createAdminService } from "./services/admin.service";
import { createArenaService } from "./services/arena.service";
import { createAuthService } from "./services/auth.service";
import { createCoursesService } from "./services/courses.service";
import { createAchievementsService } from "./services/achievements.service";
import { createExercisesService } from "./services/exercises.service";
import { createGamificationService, type Clock } from "./services/gamification.service";
import { createLessonsService } from "./services/lessons.service";
import { createMentorService } from "./services/mentor.service";
import { createProgressService } from "./services/progress.service";
import { createProjectsService } from "./services/projects.service";

export type ApiConfig = {
  /** Разрешённые origins фронтенда (точное совпадение). */
  corsOrigins: readonly string[];
  /** Пул PostgreSQL. Создаёт и закрывает вызывающая сторона (`index.ts`, тест). */
  db: Db;
  auth: {
    jwtSecret: string;
    jwtExpiresIn: JwtExpiresIn;
    /** Стоимость bcrypt (по умолчанию 10; в тестах меньше ради скорости). */
    bcryptRounds?: number;
  };
  rateLimit?: {
    /** Запросов в минуту с одного IP на `/auth/register` + `/auth/login` (по умолчанию 10). */
    authPerMinute?: number;
    /** Запросов в минуту от одного пользователя на `/mentor/*` (по умолчанию 20). */
    mentorPerMinute?: number;
  };
  /** Песочница для кода (B6). По умолчанию — `createSandbox()`; тесты могут передать свою. */
  sandbox?: Sandbox;
  /**
   * AI для наставника (B8). Не задан — наставник работает в офлайн-режиме (`services/mentor.offline.ts`):
   * заранее написанные подсказки, разбор частых ошибок, теория урока. Значения по умолчанию нет намеренно: клиент Claude создаёт только
   * `index.ts` при заданном ANTHROPIC_API_KEY, тесты не должны случайно ходить в настоящий API.
   */
  ai?: AiClient;
  /**
   * Число прокси перед API (Express `trust proxy`): IP клиента для rate limit берётся из
   * X-Forwarded-For только через столько прокси. По умолчанию 0 — заголовку не доверяем.
   */
  trustProxy?: number;
  /** Сколько `/health` ждёт ответа БД, мс (по умолчанию 2000). */
  healthDbTimeoutMs?: number;
  /** Текущее время для XP, серии и дневной цели (B7). По умолчанию `new Date()`; тесты подменяют. */
  now?: Clock;
};

/** Собирает Express-приложение без запуска сервера (его используют тесты). */
export function createApi(config: ApiConfig): Express {
  const app = express();

  app.disable("x-powered-by");
  // Число хопов, а не `true`: с `true` клиент подделал бы IP заголовком X-Forwarded-For.
  if (config.trustProxy) app.set("trust proxy", config.trustProxy);

  // CORS — первым, чтобы и ответы с ошибками (400/401/404/429/500) были доступны фронтенду.
  app.use(createCors(config.corsOrigins));
  // Заголовки безопасности (nosniff, HSTS, запрет фреймов и т. п.) — на всех ответах, включая ошибки.
  app.use(helmet());
  // Язык ответа (Accept-Language) — до express.json и rate limit: их ошибки тоже переводятся.
  app.use(localeMiddleware);
  app.use(express.json({ limit: "100kb" }));

  app.use("/docs", createDocsRouter());
  app.use("/health", createHealthRouter(config.db, config.healthDbTimeoutMs ?? 2000));

  const clock: Clock = config.now ?? (() => new Date());
  const authService = createAuthService(config.db, config.auth, clock);
  const requireAuth = createRequireAuth(config.auth.jwtSecret, authService.userExists);
  app.use(
    "/auth",
    createAuthRouter({
      service: authService,
      requireAuth,
      credentialsLimit: createRateLimit(config.rateLimit?.authPerMinute ?? 10),
    }),
  );
  app.use("/courses", createCoursesRouter({ service: createCoursesService(config.db), requireAuth }));
  app.use("/lessons", createLessonsRouter({ service: createLessonsService(config.db), requireAuth }));
  // Одна песочница на задания и проекты: общий лимит одновременных запусков и очередь.
  const sandbox = config.sandbox ?? createSandbox();
  const arenaService = createArenaService(config.db);
  app.use(
    "/exercises",
    createExercisesRouter({ service: createExercisesService(config.db, sandbox, clock), arena: arenaService, requireAuth }),
  );
  app.use("/projects", createProjectsRouter({ service: createProjectsService(config.db, sandbox, clock), requireAuth }));
  app.use("/arena", createArenaRouter({ service: arenaService, requireAuth }));
  app.use("/progress", createProgressRouter({ service: createProgressService(config.db, clock), requireAuth }));
  app.use("/stats", createStatsRouter({ service: createGamificationService(config.db, clock), requireAuth }));
  app.use("/achievements", createAchievementsRouter({ service: createAchievementsService(config.db), requireAuth }));
  app.use("/admin", createAdminRouter({ service: createAdminService(config.db), requireAuth }));
  app.use(
    "/mentor",
    createMentorRouter({
      service: createMentorService(config.db, config.ai),
      requireAuth,
      limit: createRateLimit(config.rateLimit?.mentorPerMinute ?? 20, {
        key: (req) => `user:${getAuthUser(req).id}`,
        message: MSG.mentorRateLimited,
      }),
    }),
  );

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

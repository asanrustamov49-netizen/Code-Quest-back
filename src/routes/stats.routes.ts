import { Router, type RequestHandler } from "express";
import { createAchievementsController, createStatsController } from "../controllers/stats.controller";
import type { AchievementsService } from "../services/achievements.service";
import type { GamificationService } from "../services/gamification.service";

/** `GET /stats` — XP, уровень, серия, дневная цель. */
export function createStatsRouter({ service, requireAuth }: { service: GamificationService; requireAuth: RequestHandler }): Router {
  const controller = createStatsController(service);
  const router = Router();
  router.get("/", requireAuth, controller.get);
  return router;
}

/** `GET /achievements` — каталог достижений с отметкой полученных. */
export function createAchievementsRouter({ service, requireAuth }: { service: AchievementsService; requireAuth: RequestHandler }): Router {
  const controller = createAchievementsController(service);
  const router = Router();
  router.get("/", requireAuth, controller.list);
  return router;
}

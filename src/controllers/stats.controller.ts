import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import { getLocale } from "../middlewares/locale";
import type { AchievementsService } from "../services/achievements.service";
import type { GamificationService } from "../services/gamification.service";

export function createStatsController(service: GamificationService) {
  const get: RequestHandler = async (req, res) => {
    res.json({ data: await service.getStats(getAuthUser(req).id) });
  };

  return { get };
}

export function createAchievementsController(service: AchievementsService) {
  const list: RequestHandler = async (req, res) => {
    res.json({ data: await service.listAchievements(getAuthUser(req).id, getLocale(req)) });
  };

  return { list };
}

import { Router, type RequestHandler } from "express";
import { createArenaController } from "../controllers/arena.controller";
import type { ArenaService } from "../services/arena.service";

/** `GET /arena` — задачи Code Arena. Разбор (`GET /exercises/:id/review`) — в роутере заданий. */
export function createArenaRouter({ service, requireAuth }: { service: ArenaService; requireAuth: RequestHandler }): Router {
  const controller = createArenaController(service);
  const router = Router();
  router.get("/", requireAuth, controller.list);
  return router;
}

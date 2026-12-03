import { Router, type RequestHandler } from "express";
import { createArenaController } from "../controllers/arena.controller";
import { createExercisesController } from "../controllers/exercises.controller";
import { validate } from "../middlewares/validate";
import { submitBodySchema } from "../schemas/exercises.schema";
import { idParamsSchema } from "../schemas/params.schema";
import type { ArenaService } from "../services/arena.service";
import type { ExercisesService } from "../services/exercises.service";

export type ExercisesRouterDeps = {
  service: ExercisesService;
  /** Разбор задач Code Arena (B9). */
  arena: ArenaService;
  requireAuth: RequestHandler;
};

export function createExercisesRouter({ service, arena, requireAuth }: ExercisesRouterDeps): Router {
  const controller = createExercisesController(service);
  const arenaController = createArenaController(arena);
  const router = Router();

  router.get("/:id", requireAuth, validate({ params: idParamsSchema }), controller.getOne);
  router.get("/:id/review", requireAuth, validate({ params: idParamsSchema }), arenaController.review);
  router.post("/:id/submit", requireAuth, validate({ params: idParamsSchema, body: submitBodySchema }), controller.submit);

  return router;
}

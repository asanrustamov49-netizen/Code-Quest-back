import { Router, type RequestHandler } from "express";
import { createExercisesController } from "../controllers/exercises.controller";
import { validate } from "../middlewares/validate";
import { submitBodySchema } from "../schemas/exercises.schema";
import { idParamsSchema } from "../schemas/params.schema";
import type { ExercisesService } from "../services/exercises.service";

export type ExercisesRouterDeps = {
  service: ExercisesService;
  requireAuth: RequestHandler;
};

export function createExercisesRouter({ service, requireAuth }: ExercisesRouterDeps): Router {
  const controller = createExercisesController(service);
  const router = Router();

  router.get("/:id", requireAuth, validate({ params: idParamsSchema }), controller.getOne);
  router.post("/:id/submit", requireAuth, validate({ params: idParamsSchema, body: submitBodySchema }), controller.submit);

  return router;
}

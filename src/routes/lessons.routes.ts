import { Router, type RequestHandler } from "express";
import { createLessonsController } from "../controllers/lessons.controller";
import { validate } from "../middlewares/validate";
import { idParamsSchema } from "../schemas/params.schema";
import type { LessonsService } from "../services/lessons.service";

export type LessonsRouterDeps = {
  service: LessonsService;
  requireAuth: RequestHandler;
};

export function createLessonsRouter({ service, requireAuth }: LessonsRouterDeps): Router {
  const controller = createLessonsController(service);
  const router = Router();

  router.get("/:id", requireAuth, validate({ params: idParamsSchema }), controller.getOne);

  return router;
}

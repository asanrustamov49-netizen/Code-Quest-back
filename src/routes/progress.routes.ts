import { Router, type RequestHandler } from "express";
import { createProgressController } from "../controllers/progress.controller";
import { validate } from "../middlewares/validate";
import { lessonCompleteBodySchema, progressQuerySchema } from "../schemas/progress.schema";
import type { ProgressService } from "../services/progress.service";

export type ProgressRouterDeps = {
  service: ProgressService;
  requireAuth: RequestHandler;
};

export function createProgressRouter({ service, requireAuth }: ProgressRouterDeps): Router {
  const controller = createProgressController(service);
  const router = Router();

  router.get("/", requireAuth, validate({ query: progressQuerySchema }), controller.get);
  router.post("/lesson-complete", requireAuth, validate({ body: lessonCompleteBodySchema }), controller.lessonComplete);

  return router;
}

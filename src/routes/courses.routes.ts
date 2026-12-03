import { Router, type RequestHandler } from "express";
import { createCoursesController } from "../controllers/courses.controller";
import { validate } from "../middlewares/validate";
import { courseIdParamsSchema } from "../schemas/courses.schema";
import type { CoursesService } from "../services/courses.service";

export type CoursesRouterDeps = {
  service: CoursesService;
  requireAuth: RequestHandler;
};

export function createCoursesRouter({ service, requireAuth }: CoursesRouterDeps): Router {
  const controller = createCoursesController(service);
  const router = Router();

  router.get("/", requireAuth, controller.list);
  router.get("/:id", requireAuth, validate({ params: courseIdParamsSchema }), controller.getOne);

  return router;
}

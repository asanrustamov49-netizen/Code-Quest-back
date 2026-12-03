import { Router, type RequestHandler } from "express";
import { createProjectsController } from "../controllers/projects.controller";
import { validate } from "../middlewares/validate";
import { idParamsSchema } from "../schemas/params.schema";
import { checklistBodySchema, completeBodySchema } from "../schemas/projects.schema";
import type { ProjectsService } from "../services/projects.service";

export function createProjectsRouter({ service, requireAuth }: { service: ProjectsService; requireAuth: RequestHandler }): Router {
  const controller = createProjectsController(service);
  const router = Router();

  router.get("/", requireAuth, controller.list);
  router.get("/:id", requireAuth, validate({ params: idParamsSchema }), controller.getOne);
  router.patch("/:id/checklist", requireAuth, validate({ params: idParamsSchema, body: checklistBodySchema }), controller.updateChecklist);
  router.post("/:id/complete", requireAuth, validate({ params: idParamsSchema, body: completeBodySchema }), controller.complete);

  return router;
}

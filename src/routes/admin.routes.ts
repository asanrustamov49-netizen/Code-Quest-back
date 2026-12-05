import { Router, type RequestHandler } from "express";
import { createAdminController } from "../controllers/admin.controller";
import { validate } from "../middlewares/validate";
import { adminCourseBodySchema, adminUsersQuerySchema } from "../schemas/admin.schema";
import { idParamsSchema } from "../schemas/params.schema";
import type { AdminService } from "../services/admin.service";

/** `/admin/*` — только для роли admin (проверка в сервисе и в функциях БД, миграция 012). */
export function createAdminRouter({ service, requireAuth }: { service: AdminService; requireAuth: RequestHandler }): Router {
  const controller = createAdminController(service);
  const router = Router();
  router.get("/overview", requireAuth, controller.overview);
  router.get("/users", requireAuth, validate({ query: adminUsersQuerySchema }), controller.users);
  router.get("/courses", requireAuth, controller.courses);
  router.patch("/courses/:id", requireAuth, validate({ params: idParamsSchema, body: adminCourseBodySchema }), controller.updateCourse);
  return router;
}

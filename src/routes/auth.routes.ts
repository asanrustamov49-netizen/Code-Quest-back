import { Router, type RequestHandler } from "express";
import { createAuthController } from "../controllers/auth.controller";
import { validate } from "../middlewares/validate";
import { loginBodySchema, registerBodySchema, updateMeBodySchema } from "../schemas/auth.schema";
import type { AuthService } from "../services/auth.service";

export type AuthRouterDeps = {
  service: AuthService;
  requireAuth: RequestHandler;
  /** Общий лимит на register + login (один экземпляр). Стоит до validate: считаются и невалидные попытки. */
  credentialsLimit: RequestHandler;
};

export function createAuthRouter({ service, requireAuth, credentialsLimit }: AuthRouterDeps): Router {
  const controller = createAuthController(service);
  const router = Router();

  router.post("/register", credentialsLimit, validate({ body: registerBodySchema }), controller.register);
  router.post("/login", credentialsLimit, validate({ body: loginBodySchema }), controller.login);
  router.get("/me", requireAuth, controller.me);
  router.patch("/me", requireAuth, validate({ body: updateMeBodySchema }), controller.updateMe);

  return router;
}

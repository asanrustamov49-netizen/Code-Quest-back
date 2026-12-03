import { Router, type RequestHandler } from "express";
import { createMentorController } from "../controllers/mentor.controller";
import { validate } from "../middlewares/validate";
import { chatBodySchema, explainBodySchema, hintBodySchema } from "../schemas/mentor.schema";
import type { MentorService } from "../services/mentor.service";

export type MentorRouterDeps = {
  service: MentorService;
  requireAuth: RequestHandler;
  /** Лимит на пользователя, общий для всех маршрутов наставника. Стоит после requireAuth: ключ — id пользователя. */
  limit: RequestHandler;
};

export function createMentorRouter({ service, requireAuth, limit }: MentorRouterDeps): Router {
  const controller = createMentorController(service);
  const router = Router();

  router.post("/hint", requireAuth, limit, validate({ body: hintBodySchema }), controller.hint);
  router.post("/explain", requireAuth, limit, validate({ body: explainBodySchema }), controller.explain);
  router.post("/chat", requireAuth, limit, validate({ body: chatBodySchema }), controller.chat);

  return router;
}

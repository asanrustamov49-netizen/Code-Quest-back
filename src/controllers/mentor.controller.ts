import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import { getLocale } from "../middlewares/locale";
import type { ChatBody, ExplainBody, HintBody } from "../schemas/mentor.schema";
import type { MentorService } from "../services/mentor.service";

export function createMentorController(service: MentorService) {
  const hint: RequestHandler = async (req, res) => {
    res.json({ data: await service.hint(getAuthUser(req).id, req.body as HintBody, getLocale(req)) });
  };

  const explain: RequestHandler = async (req, res) => {
    res.json({ data: await service.explain(getAuthUser(req).id, req.body as ExplainBody, getLocale(req)) });
  };

  const chat: RequestHandler = async (req, res) => {
    res.json({ data: await service.chat(getAuthUser(req).id, req.body as ChatBody, getLocale(req)) });
  };

  return { hint, explain, chat };
}

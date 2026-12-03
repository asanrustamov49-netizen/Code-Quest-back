import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import type { ExplainBody, HintBody } from "../schemas/mentor.schema";
import type { MentorService } from "../services/mentor.service";

export function createMentorController(service: MentorService) {
  const hint: RequestHandler = async (req, res) => {
    res.json({ data: await service.hint(getAuthUser(req).id, req.body as HintBody) });
  };

  const explain: RequestHandler = async (req, res) => {
    res.json({ data: await service.explain(getAuthUser(req).id, req.body as ExplainBody) });
  };

  return { hint, explain };
}

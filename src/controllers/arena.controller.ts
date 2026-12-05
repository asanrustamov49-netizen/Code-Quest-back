import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import { getLocale } from "../middlewares/locale";
import type { IdParams } from "../schemas/params.schema";
import type { ArenaService } from "../services/arena.service";

export function createArenaController(service: ArenaService) {
  const list: RequestHandler = async (req, res) => {
    res.json({ data: await service.listArena(getAuthUser(req).id, getLocale(req)) });
  };

  const review: RequestHandler = async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    res.json({ data: await service.getReview(getAuthUser(req).id, id, getLocale(req)) });
  };

  return { list, review };
}

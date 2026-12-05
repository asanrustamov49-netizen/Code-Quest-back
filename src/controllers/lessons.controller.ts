import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import { getLocale } from "../middlewares/locale";
import type { IdParams } from "../schemas/params.schema";
import type { LessonsService } from "../services/lessons.service";

export function createLessonsController(service: LessonsService) {
  const getOne: RequestHandler = async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    res.json({ data: await service.getLesson(getAuthUser(req).id, id, getLocale(req)) });
  };

  return { getOne };
}

import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import { getLocale } from "../middlewares/locale";
import type { LessonCompleteBody, ProgressQuery } from "../schemas/progress.schema";
import type { ProgressService } from "../services/progress.service";

export function createProgressController(service: ProgressService) {
  const get: RequestHandler = async (req, res) => {
    const { courseId } = req.query as unknown as ProgressQuery;
    res.json({ data: await service.getProgress(getAuthUser(req).id, courseId) });
  };

  const lessonComplete: RequestHandler = async (req, res) => {
    const { lessonId } = req.body as LessonCompleteBody;
    res.json({ data: await service.completeTheoryLesson(getAuthUser(req).id, lessonId, getLocale(req)) });
  };

  return { get, lessonComplete };
}

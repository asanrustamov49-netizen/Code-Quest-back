import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import type { CourseIdParams } from "../schemas/courses.schema";
import type { CoursesService } from "../services/courses.service";
import { AppError } from "../utils/AppError";

export function createCoursesController(service: CoursesService) {
  const list: RequestHandler = async (req, res) => {
    res.json({ data: await service.listCourses(getAuthUser(req).id) });
  };

  const getOne: RequestHandler = async (req, res) => {
    const { id } = req.params as unknown as CourseIdParams;
    const course = await service.getCourse(getAuthUser(req).id, id);
    if (!course) throw new AppError(404, "NOT_FOUND", "Курс не найден");
    res.json({ data: course });
  };

  return { list, getOne };
}

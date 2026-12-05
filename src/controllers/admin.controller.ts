import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import { getLocale } from "../middlewares/locale";
import type { AdminCourseBody, AdminUsersQuery } from "../schemas/admin.schema";
import type { IdParams } from "../schemas/params.schema";
import type { AdminService } from "../services/admin.service";

export function createAdminController(service: AdminService) {
  const overview: RequestHandler = async (req, res) => {
    res.json({ data: await service.getOverview(getAuthUser(req).id) });
  };

  const users: RequestHandler = async (req, res) => {
    const { limit, offset } = req.query as unknown as AdminUsersQuery;
    const page = await service.listUsers(getAuthUser(req).id, limit, offset);
    res.json({ data: page.users, meta: { total: page.total, limit, offset } });
  };

  const courses: RequestHandler = async (req, res) => {
    res.json({ data: await service.listCourses(getAuthUser(req).id, getLocale(req)) });
  };

  const updateCourse: RequestHandler = async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const { published } = req.body as AdminCourseBody;
    res.json({ data: await service.setCoursePublished(getAuthUser(req).id, id, published, getLocale(req)) });
  };

  return { overview, users, courses, updateCourse };
}

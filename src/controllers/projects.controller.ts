import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import { getLocale } from "../middlewares/locale";
import type { ChecklistBody, CompleteBody } from "../schemas/projects.schema";
import type { IdParams } from "../schemas/params.schema";
import type { ProjectsService } from "../services/projects.service";

export function createProjectsController(service: ProjectsService) {
  const list: RequestHandler = async (req, res) => {
    res.json({ data: await service.listProjects(getAuthUser(req).id, getLocale(req)) });
  };

  const getOne: RequestHandler = async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    res.json({ data: await service.getProject(getAuthUser(req).id, id, getLocale(req)) });
  };

  const updateChecklist: RequestHandler = async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const { done } = req.body as ChecklistBody;
    res.json({ data: await service.updateChecklist(getAuthUser(req).id, id, done, getLocale(req)) });
  };

  const complete: RequestHandler = async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const { code } = req.body as CompleteBody;
    res.json({ data: await service.complete(getAuthUser(req).id, id, code, getLocale(req)) });
  };

  return { list, getOne, updateChecklist, complete };
}

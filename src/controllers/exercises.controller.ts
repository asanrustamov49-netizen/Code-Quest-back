import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import { getLocale } from "../middlewares/locale";
import type { SubmitBody } from "../schemas/exercises.schema";
import type { IdParams } from "../schemas/params.schema";
import type { ExercisesService } from "../services/exercises.service";

export function createExercisesController(service: ExercisesService) {
  const getOne: RequestHandler = async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    res.json({ data: await service.getExercise(getAuthUser(req).id, id, getLocale(req)) });
  };

  const submit: RequestHandler = async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const { answer } = req.body as SubmitBody;
    res.json({ data: await service.submit(getAuthUser(req).id, id, answer, getLocale(req)) });
  };

  return { getOne, submit };
}

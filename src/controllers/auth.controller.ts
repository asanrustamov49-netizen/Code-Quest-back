import type { RequestHandler } from "express";
import { getAuthUser } from "../middlewares/auth";
import type { LoginInput, RegisterInput, UpdateMeInput } from "../schemas/auth.schema";
import type { AuthService } from "../services/auth.service";
import { MSG } from "../i18n/messages";
import { AppError } from "../utils/AppError";

/** Тело уже проверено и разобрано `validate` — здесь только вызов сервиса и ответ. */
export function createAuthController(service: AuthService) {
  const register: RequestHandler = async (req, res) => {
    res.status(201).json({ data: await service.register(req.body as RegisterInput) });
  };

  const login: RequestHandler = async (req, res) => {
    res.json({ data: await service.login(req.body as LoginInput) });
  };

  const me: RequestHandler = async (req, res) => {
    const result = await service.getMe(getAuthUser(req).id);
    if (!result) throw new AppError(401, "UNAUTHORIZED", MSG.unauthorized);
    res.json({ data: result });
  };

  const updateMe: RequestHandler = async (req, res) => {
    const result = await service.updateMe(getAuthUser(req).id, req.body as UpdateMeInput);
    if (!result) throw new AppError(401, "UNAUTHORIZED", MSG.unauthorized);
    res.json({ data: result });
  };

  return { register, login, me, updateMe };
}

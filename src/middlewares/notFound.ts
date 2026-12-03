import type { RequestHandler } from "express";
import { AppError } from "../utils/AppError";

export const notFound: RequestHandler = (req) => {
  throw new AppError(404, "NOT_FOUND", `Маршрут ${req.method} ${req.path} не найден`);
};

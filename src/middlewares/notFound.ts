import type { RequestHandler } from "express";
import { routeNotFound } from "../i18n/messages";
import { AppError } from "../utils/AppError";

export const notFound: RequestHandler = (req) => {
  throw new AppError(404, "NOT_FOUND", routeNotFound(req.method, req.path));
};

import { Router } from "express";
import { createHealthController } from "../controllers/health.controller";
import type { Db } from "../plugins/db";

export function createHealthRouter(db: Db, timeoutMs: number): Router {
  const router = Router();
  router.get("/", createHealthController(db, timeoutMs));
  return router;
}

import type { AuthUser } from "./auth";

declare global {
  namespace Express {
    interface Request {
      /** Есть только за `requireAuth`. */
      user?: AuthUser;
    }
  }
}

export {};

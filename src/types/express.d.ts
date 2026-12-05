import type { Locale } from "../i18n/locale";
import type { AuthUser } from "./auth";

declare global {
  namespace Express {
    interface Request {
      /** Есть только за `requireAuth`. */
      user?: AuthUser;
      /** Язык запроса (`middlewares/locale.ts`); читать через `getLocale(req)`. */
      locale?: Locale;
    }
  }
}

export {};

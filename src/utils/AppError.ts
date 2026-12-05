import { pick, type Locale, type Localized } from "../i18n/locale";

/**
 * Ожидаемая ошибка API: превращается в ответ `{ error: { code, message, details? } }`.
 * Сообщение — на всех языках (`i18n/messages.ts`); язык выбирает `errorHandler` по запросу.
 * `Error.message` — русский текст (для логов).
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly localized: Localized;

  constructor(status: number, code: string, message: Localized, details?: unknown) {
    super(message.ru);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.localized = message;
    if (details !== undefined) {
      this.details = details;
    }
  }

  messageFor(locale: Locale): string {
    return pick(this.localized, locale);
  }
}

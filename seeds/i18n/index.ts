import type { ContentTranslation, TranslatedLocale } from "../types";
import { en } from "./en";
import { ky } from "./ky";

/** Переводы контента. Русский — в основных seed-файлах (course-js.ts, arena.ts, …). */
export const contentTranslations: Record<TranslatedLocale, ContentTranslation> = { ky, en };

const TRANSLATED_LOCALES = Object.keys(contentTranslations) as TranslatedLocale[];

type Kind = Exclude<keyof ContentTranslation, "hints">;

/**
 * Значение колонки `translations` для записи контента: `{ ky: {...}, en: {...} }`.
 * У заданий к переводу добавляются подсказки (`hints`) из того же языка.
 */
export function translationsFor(kind: Kind, key: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const locale of TRANSLATED_LOCALES) {
    const source = contentTranslations[locale];
    const entry = source[kind][key];
    const hints = kind === "exercises" ? source.hints[key] : undefined;
    if (entry === undefined && hints === undefined) continue;
    result[locale] = { ...(entry ?? {}), ...(hints ? { hints } : {}) };
  }
  return result;
}

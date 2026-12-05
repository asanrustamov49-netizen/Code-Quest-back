/** Языки API: кыргызский, русский (по умолчанию и запасной), английский. */
export const LOCALES = ["ky", "ru", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "ru";

/** Текст на всех языках API. */
export type Localized = Record<Locale, string>;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/**
 * Язык запроса по `Accept-Language`: первый из ky / ru / en по убыванию `q` (регион `-US` не важен).
 * Нет заголовка, пусто или ни одного знакомого языка → `ru`.
 */
export function parseAcceptLanguage(header: string | undefined): Locale {
  if (!header) return DEFAULT_LOCALE;
  const candidates = header
    .split(",")
    .map((part, order) => {
      const [tag = "", ...params] = part.trim().split(";");
      const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const q = qParam === undefined ? 1 : Number(qParam.slice(2));
      return { lang: tag.trim().toLowerCase().split("-")[0] ?? "", q: Number.isFinite(q) ? q : 0, order };
    })
    .filter((c) => c.q > 0 && isLocale(c.lang))
    .sort((a, b) => b.q - a.q || a.order - b.order);
  const best = candidates[0]?.lang;
  return isLocale(best) ? best : DEFAULT_LOCALE;
}

/** Текст на нужном языке; пустой перевод → русский. */
export function pick(text: Localized, locale: Locale): string {
  return text[locale] || text.ru;
}

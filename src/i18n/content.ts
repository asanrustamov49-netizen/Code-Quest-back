import type { Locale } from "./locale";

/**
 * Перевод учебного контента из колонки `translations` (миграция 011):
 * `{ "ky": { "title": "…", … }, "en": { … } }`. Русский текст лежит в обычных колонках
 * и служит запасным: нет перевода поля (или он битый) → русский.
 */
function entry(translations: unknown, locale: Locale): Record<string, unknown> | null {
  if (locale === "ru" || typeof translations !== "object" || translations === null) return null;
  const value = (translations as Record<string, unknown>)[locale];
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Строковое поле на языке запроса; нет перевода или он пустой → `fallback` (русский). */
export function trText(translations: unknown, locale: Locale, field: string, fallback: string): string {
  const value = entry(translations, locale)?.[field];
  return typeof value === "string" && value.trim() !== "" ? value : fallback;
}

/**
 * Список строк на языке запроса (варианты ответа, пункты чек-листа, имена тестов, подсказки).
 * Перевод принимается, только если он той же длины, что русский: на номерах пунктов держатся
 * `answer.index` и `checklist_state`, а имена тестов сопоставляются с тестами по номеру.
 */
export function trList(translations: unknown, locale: Locale, field: string, fallback: readonly string[]): string[] {
  const value = entry(translations, locale)?.[field];
  if (
    Array.isArray(value) &&
    value.length === fallback.length &&
    value.every((item) => typeof item === "string" && item.trim() !== "")
  ) {
    return value as string[];
  }
  return [...fallback];
}

/** Имена тестов на языке запроса — по номеру теста в `tests` (включая скрытые). */
export function trTestNames<T extends { name: string }>(translations: unknown, locale: Locale, tests: readonly T[]): T[] {
  const names = trList(
    translations,
    locale,
    "tests",
    tests.map((t) => t.name),
  );
  return tests.map((t, i) => ({ ...t, name: names[i]! }));
}

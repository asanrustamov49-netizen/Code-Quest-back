import { describe, expect, it } from "vitest";
import { achievements } from "../seeds/achievements";
import { arenaExercises } from "../seeds/arena";
import { javascriptCourse } from "../seeds/course-js";
import { contentTranslations, translationsFor } from "../seeds/i18n";
import { projects } from "../seeds/projects";
import type { TranslatedLocale } from "../seeds/types";

/**
 * B11: переводы контента сидов (ky, en). Русский — исходник; переводы должны покрывать его целиком,
 * сохранять длину списков (на номерах держатся ответы и чек-лист) и не менять код.
 */

const modules = javascriptCourse.modules;
const lessons = modules.flatMap((m) => m.lessons);
const exercises = lessons.flatMap((l) => l.exercises);
const LOCALES = Object.keys(contentTranslations) as TranslatedLocale[];

const sorted = (values: Iterable<string>) => [...values].sort();

/** Все строки объекта (рекурсивно). */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

/** Инлайн-код `…` без кириллицы: код не переводится. */
function inlineCode(text: string): string[] {
  return [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]!).filter((code) => !/[Ѐ-ӿ]/.test(code));
}

/**
 * Строки в кавычках с кириллицей — ожидаемые значения тестов на русском («ноль»). Шаблоны с `<…>`
 * («Привет, <имя>!») проверяются по частям вне `<…>`: подпись места для подстановки переводится.
 */
function russianLiterals(text: string): string[] {
  return [...text.matchAll(/"([^"\n]*)"/g)]
    .flatMap((m) => m[1]!.split(/<[^>]*>/))
    .filter((literal) => /[Ѐ-ӿ]/.test(literal));
}

describe.each(LOCALES)("переводы контента: %s", (locale) => {
  const tr = contentTranslations[locale];

  it("покрыт весь контент, лишних ключей нет", () => {
    expect(sorted(Object.keys(tr.courses))).toEqual([javascriptCourse.slug]);
    expect(sorted(Object.keys(tr.modules))).toEqual(sorted(modules.map((m) => m.slug)));
    expect(sorted(Object.keys(tr.lessons))).toEqual(sorted(lessons.map((l) => l.slug)));
    expect(sorted(Object.keys(tr.exercises))).toEqual(sorted([...exercises, ...arenaExercises].map((e) => e.slug)));
    expect(sorted(Object.keys(tr.hints))).toEqual(sorted(exercises.map((e) => e.slug)));
    expect(sorted(Object.keys(tr.achievements))).toEqual(sorted(achievements.map((a) => a.code)));
    expect(sorted(Object.keys(tr.projects))).toEqual(sorted(projects.map((p) => p.slug)));
  });

  it("нет пустых строк", () => {
    for (const text of strings(tr)) expect(text.trim().length).toBeGreaterThan(0);
  });

  it("списки той же длины, что русские", () => {
    for (const e of exercises) {
      const t = tr.exercises[e.slug]!;
      if (e.type === "choice" || e.type === "concept") {
        expect(t.choices, e.slug).toHaveLength(e.options.choices.length);
      } else {
        expect(t.choices, e.slug).toBeUndefined();
      }
      if (e.type === "code" || e.type === "fix_bug") expect(t.tests, e.slug).toHaveLength(e.tests.length);
      else expect(t.tests, e.slug).toBeUndefined();
      expect(tr.hints[e.slug], e.slug).toHaveLength(3);
    }
    for (const e of arenaExercises) {
      expect(tr.exercises[e.slug]!.tests, e.slug).toHaveLength(e.tests.length);
      expect(tr.exercises[e.slug]!.explanation, e.slug).toBeTruthy();
    }
    for (const p of projects) {
      expect(tr.projects[p.slug]!.checklist, p.slug).toHaveLength(p.checklist.length);
      expect(tr.projects[p.slug]!.tests, p.slug).toHaveLength(p.tests.length);
    }
  });

  it("код и русские ожидаемые значения из условия остаются в переводе", () => {
    for (const e of [...exercises, ...arenaExercises]) {
      const prompt = tr.exercises[e.slug]!.prompt;
      for (const code of inlineCode(e.prompt)) expect(prompt, `${e.slug}: ${code}`).toContain(code);
      for (const literal of russianLiterals(e.prompt)) expect(prompt, `${e.slug}: ${literal}`).toContain(literal);
    }
    for (const l of lessons) {
      const content = tr.lessons[l.slug]!.contentMd;
      for (const code of inlineCode(l.contentMd)) expect(content, `${l.slug}: ${code}`).toContain(code);
      const fences = (text: string) => (text.match(/^```/gm) ?? []).length;
      expect(fences(content), `${l.slug}: блоки кода`).toBe(fences(l.contentMd));
    }
  });

  it("подсказки не содержат готового ответа", () => {
    for (const e of exercises) {
      const text = tr.hints[e.slug]!.join("\n");
      if (e.type === "code" || e.type === "fix_bug") {
        expect(text, e.slug).not.toContain(e.answer.solution);
      } else if (e.type === "choice" || e.type === "concept") {
        expect(text, e.slug).not.toContain(tr.exercises[e.slug]!.choices![e.answer.index]!);
        expect(text, e.slug).not.toContain(e.options.choices[e.answer.index]!);
      } else if (e.type === "fill_blank") {
        for (const value of e.answer.values) {
          const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          expect(text, `${e.slug}: ${value}`).not.toMatch(new RegExp(`(^|[^\\w<])${escaped}([^\\w=]|$)`));
        }
      } else if (e.type === "predict_output" && e.answer.output.length >= 8) {
        expect(text, e.slug).not.toContain(e.answer.output);
      }
    }
  });

  it("в словах не смешаны кириллица и латиница", () => {
    for (const text of strings(tr)) {
      for (const [word] of text.matchAll(/\p{L}+/gu)) {
        expect(/[a-z]/i.test(word) && /[Ѐ-ӿ]/.test(word), word).toBe(false);
      }
    }
  });
});

describe("translationsFor", () => {
  it("собирает { ky, en } и добавляет подсказки к заданию", () => {
    const value = translationsFor("exercises", "js-hello-choice") as Record<TranslatedLocale, { prompt: string; hints: string[] }>;
    expect(Object.keys(value).sort()).toEqual(["en", "ky"]);
    expect(value.en.prompt).toBe(contentTranslations.en.exercises["js-hello-choice"]!.prompt);
    expect(value.ky.hints).toEqual(contentTranslations.ky.hints["js-hello-choice"]);
  });

  it("у задачи Arena подсказок нет", () => {
    const value = translationsFor("exercises", "arena-fizzbuzz") as Record<TranslatedLocale, Record<string, unknown>>;
    expect(value.en).not.toHaveProperty("hints");
    expect(value.en.explanation).toBeTruthy();
  });

  it("для неизвестного ключа — пустой объект", () => {
    expect(translationsFor("courses", "nope")).toEqual({});
  });
});

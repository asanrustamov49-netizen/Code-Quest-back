import { describe, expect, it } from "vitest";
import { achievements } from "../seeds/achievements";
import { arenaExercises } from "../seeds/arena";
import { exerciseHints } from "../seeds/hints";
import { javascriptCourse } from "../seeds/course-js";
import { projects } from "../seeds/projects";
import type { ExerciseSeed } from "../seeds/types";
import { captureOutput, runTestCases } from "./helpers/runSeedCode";

const lessons = javascriptCourse.modules.flatMap((module) => module.lessons);
const exercises = lessons.flatMap((lesson) => lesson.exercises);

function byType<T extends ExerciseSeed["type"]>(...types: T[]) {
  return exercises.filter((e): e is Extract<ExerciseSeed, { type: T }> => (types as string[]).includes(e.type));
}

describe("структура курса JavaScript (требования B1)", () => {
  it("4 модуля по 3 урока", () => {
    expect(javascriptCourse.modules).toHaveLength(4);
    for (const module of javascriptCourse.modules) {
      expect(module.lessons).toHaveLength(3);
    }
  });

  it("в каждом уроке 2–4 задания разных типов и минимум одно задание code", () => {
    for (const lesson of lessons) {
      const types = lesson.exercises.map((e) => e.type);
      expect(types.length, lesson.slug).toBeGreaterThanOrEqual(2);
      expect(types.length, lesson.slug).toBeLessThanOrEqual(4);
      expect(new Set(types).size, `${lesson.slug}: типы повторяются`).toBe(types.length);
      expect(types, lesson.slug).toContain("code");
    }
  });

  it("в курсе есть все шесть типов заданий из ТЗ", () => {
    expect(new Set(exercises.map((e) => e.type))).toEqual(
      new Set(["choice", "fill_blank", "predict_output", "fix_bug", "code", "concept"]),
    );
  });

  it("slug уникальны во всём контенте", () => {
    const slugs = [
      javascriptCourse.slug,
      ...javascriptCourse.modules.map((m) => m.slug),
      ...lessons.map((l) => l.slug),
      ...exercises.map((e) => e.slug),
      ...arenaExercises.map((e) => e.slug),
      ...projects.map((p) => p.slug),
    ];
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

describe("задания решаемы и проверяемы", () => {
  it.each(byType("code", "fix_bug").map((e) => [e.slug, e] as const))(
    "%s: 3–5 тестов, эталон проходит все, стартовый код — нет",
    (_slug, exercise) => {
      expect(exercise.tests.length).toBeGreaterThanOrEqual(3);
      expect(exercise.tests.length).toBeLessThanOrEqual(5);

      const solution = runTestCases(exercise.answer.solution, exercise.tests);
      expect(solution.filter((r) => !r.passed)).toEqual([]);

      const starter = runTestCases(exercise.starterCode, exercise.tests);
      expect(starter.some((r) => !r.passed)).toBe(true);
    },
  );

  it.each(byType("predict_output").map((e) => [e.slug, e] as const))(
    "%s: ожидаемый вывод совпадает с реальным",
    (_slug, exercise) => {
      expect(captureOutput(exercise.starterCode)).toBe(exercise.answer.output);
    },
  );

  it.each(byType("choice", "concept").map((e) => [e.slug, e] as const))(
    "%s: индекс ответа указывает на существующий вариант",
    (_slug, exercise) => {
      expect(exercise.options.choices.length).toBeGreaterThanOrEqual(2);
      expect(exercise.options.choices[exercise.answer.index]).toBeDefined();
    },
  );

  it.each(byType("fill_blank").map((e) => [e.slug, e] as const))(
    "%s: число пропусков ___ равно числу ответов",
    (_slug, exercise) => {
      const blanks = exercise.starterCode.split("___").length - 1;
      expect(blanks).toBe(exercise.answer.values.length);
    },
  );
});

describe("достижения и проекты", () => {
  it("6 достижений с уникальными кодами из плана", () => {
    expect(achievements.map((a) => a.code).sort()).toEqual(
      ["first_code", "first_lesson", "module_done", "no_hints_5", "project_done", "streak_3"].sort(),
    );
  });

  it("3 проекта из ТЗ, каждый привязан к существующему модулю", () => {
    const moduleSlugs = new Set(javascriptCourse.modules.map((m) => m.slug));

    expect(projects.map((p) => p.slug)).toEqual(["quiz-game", "todo-list", "expense-tracker"]);
    for (const project of projects) {
      expect(moduleSlugs.has(project.requiredModuleSlug), project.slug).toBe(true);
      expect(project.checklist.length).toBeGreaterThan(0);
    }
  });

  it.each(projects.map((p) => [p.slug, p] as const))(
    "%s: эталон проходит все тесты, заготовка — нет",
    (_slug, project) => {
      expect(runTestCases(project.solution, project.tests).filter((r) => !r.passed)).toEqual([]);
      expect(runTestCases(project.starterCode, project.tests).some((r) => !r.passed)).toBe(true);
    },
  );
});

describe("задачи Code Arena (B9)", () => {
  it.each(arenaExercises.map((e) => [e.slug, e] as const))(
    "%s: 3–5 тестов, есть открытые и скрытые, эталон проходит все, стартовый код — нет, разбор написан",
    (_slug, exercise) => {
      expect(exercise.tests.length).toBeGreaterThanOrEqual(3);
      expect(exercise.tests.length).toBeLessThanOrEqual(5);
      expect(exercise.tests.some((t) => t.hidden)).toBe(true);
      expect(exercise.tests.some((t) => !t.hidden)).toBe(true);
      expect(runTestCases(exercise.answer.solution, exercise.tests).filter((r) => !r.passed)).toEqual([]);
      expect(runTestCases(exercise.starterCode, exercise.tests).some((r) => !r.passed)).toBe(true);
      expect(exercise.answer.explanation.trim().length).toBeGreaterThan(50);
    },
  );
});

describe("подсказки AI-наставника без AI (B8)", () => {
  it("у каждого задания три непустые подсказки; лишних ключей нет", () => {
    expect(Object.keys(exerciseHints).sort()).toEqual(exercises.map((e) => e.slug).sort());
    for (const exercise of exercises) {
      const hints = exerciseHints[exercise.slug]!;
      expect(hints, exercise.slug).toHaveLength(3);
      for (const hint of hints) expect(hint.trim().length, exercise.slug).toBeGreaterThan(20);
    }
  });

  it("подсказки не содержат готового ответа", () => {
    for (const exercise of exercises) {
      const text = exerciseHints[exercise.slug]!.join("\n");
      if (exercise.type === "code" || exercise.type === "fix_bug") {
        expect(text, exercise.slug).not.toContain(exercise.answer.solution);
      } else if (exercise.type === "choice" || exercise.type === "concept") {
        expect(text, exercise.slug).not.toContain(exercise.options.choices[exercise.answer.index]!);
      } else if (exercise.type === "fill_blank") {
        // Ответ пропуска не должен встречаться отдельным словом / оператором (например, «else», «push», «<»).
        for (const value of exercise.answer.values) {
          const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          expect(text, `${exercise.slug}: ${value}`).not.toMatch(new RegExp(`(^|[^\\w<])${escaped}([^\\w=]|$)`));
        }
      }
    }
  });
});

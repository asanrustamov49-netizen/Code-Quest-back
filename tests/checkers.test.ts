import { describe, expect, it } from "vitest";
import { javascriptCourse } from "../seeds/course-js";
import { checkAnswer, isCheckableType, type CheckableType } from "../src/services/checkers";

/**
 * Контракт seed ↔ проверка (B4): каждое не-кодовое задание курса принимает собственный эталон
 * (переданный в той же форме, что и от клиента) и отклоняет заведомо неверный ответ.
 */
const exercises = javascriptCourse.modules.flatMap((m) => m.lessons.flatMap((l) => l.exercises));

describe("checkAnswer на заданиях seed-курса", () => {
  const checkable = exercises.flatMap((e) => (isCheckableType(e.type) ? [{ ...e, type: e.type as CheckableType }] : []));

  it("в курсе есть задания всех не-кодовых типов", () => {
    expect(new Set(checkable.map((e) => e.type))).toEqual(new Set(["choice", "concept", "fill_blank", "predict_output"]));
  });

  it.each(checkable.map((e) => [e.slug, e] as const))("%s: эталон → passed, неверный → failed", (_slug, exercise) => {
    expect(checkAnswer(exercise.type, exercise.answer, exercise.answer).passed).toBe(true);

    const wrong =
      "index" in exercise.answer
        ? { index: exercise.answer.index + 1 }
        : "values" in exercise.answer
          ? { values: exercise.answer.values.map((v) => `${v}x`) }
          : { output: `${(exercise.answer as { output: string }).output}\nлишняя строка` };
    expect(checkAnswer(exercise.type, exercise.answer, wrong).passed).toBe(false);
  });

  it("code и fix_bug не проверяются здесь (B6)", () => {
    expect(isCheckableType("code")).toBe(false);
    expect(isCheckableType("fix_bug")).toBe(false);
  });
});

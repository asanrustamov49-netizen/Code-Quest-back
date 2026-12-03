import type { ZodType } from "zod";
import { checkChoice, choiceAnswerSchema } from "./choice";
import { checkFillBlank, fillBlankAnswerSchema } from "./fillBlank";
import { checkPredictOutput, predictOutputAnswerSchema } from "./predictOutput";

/** Типы заданий, которые проверяются без запуска кода. `code` / `fix_bug` — песочница (B6). */
export type CheckableType = "choice" | "concept" | "fill_blank" | "predict_output";

export type CheckResult = { passed: boolean; feedback: string };

type Checker = {
  schema: ZodType;
  check: (expected: never, given: never) => boolean;
  /** Сообщение при неверном ответе. Правильный ответ не раскрывает. */
  failed: string;
};

const CHECKERS: Record<CheckableType, Checker> = {
  choice: { schema: choiceAnswerSchema, check: checkChoice, failed: "Неверно. Подумай ещё раз и попробуй снова." },
  concept: { schema: choiceAnswerSchema, check: checkChoice, failed: "Неверно. Перечитай теорию и попробуй снова." },
  fill_blank: {
    schema: fillBlankAnswerSchema,
    check: checkFillBlank,
    failed: "Не все пропуски заполнены верно. Попробуй ещё раз.",
  },
  predict_output: {
    schema: predictOutputAnswerSchema,
    check: checkPredictOutput,
    failed: "Вывод не совпадает. Пройди по коду построчно и попробуй снова.",
  },
};

export const PASSED_FEEDBACK = "Верно!";

export function isCheckableType(type: string): type is CheckableType {
  return Object.hasOwn(CHECKERS, type);
}

/** zod-схема ответа клиента для типа задания. */
export function answerSchemaFor(type: CheckableType): ZodType {
  return CHECKERS[type].schema;
}

/**
 * Проверяет ответ. `expected` — `exercises.answer`, `given` — ответ клиента (форма проверяется
 * здесь же: не та форма → `failed`; понятную 400 даёт сервис до вызова).
 */
export function checkAnswer(type: CheckableType, expected: unknown, given: unknown): CheckResult {
  const checker = CHECKERS[type];
  const parsed = checker.schema.safeParse(given);
  const passed = parsed.success && (checker.check as (e: unknown, g: unknown) => boolean)(expected, parsed.data);
  return { passed, feedback: passed ? PASSED_FEEDBACK : checker.failed };
}

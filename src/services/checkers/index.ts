import type { ZodType } from "zod";
import { pick, type Locale, type Localized } from "../../i18n/locale";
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
  failed: Localized;
};

const CHECKERS: Record<CheckableType, Checker> = {
  choice: { schema: choiceAnswerSchema, check: checkChoice, failed: {
      ru: "Неверно. Подумай ещё раз и попробуй снова.",
      ky: "Туура эмес. Дагы бир ойлонуп, кайра аракет кыл.",
      en: "Not quite. Think again and try once more.",
    },
  },
  concept: { schema: choiceAnswerSchema, check: checkChoice, failed: {
      ru: "Неверно. Перечитай теорию и попробуй снова.",
      ky: "Туура эмес. Теорияны кайра окуп, дагы аракет кыл.",
      en: "Not quite. Reread the theory and try again.",
    },
  },
  fill_blank: {
    schema: fillBlankAnswerSchema,
    check: checkFillBlank,
    failed: {
      ru: "Не все пропуски заполнены верно. Попробуй ещё раз.",
      ky: "Бардык боштуктар туура толтурулган жок. Дагы аракет кыл.",
      en: "Not all blanks are filled in correctly. Try again.",
    },
  },
  predict_output: {
    schema: predictOutputAnswerSchema,
    check: checkPredictOutput,
    failed: {
      ru: "Вывод не совпадает. Пройди по коду построчно и попробуй снова.",
      ky: "Консолдогу натыйжа дал келбейт. Кодду сап-сабы менен карап чыгып, кайра аракет кыл.",
      en: "The output doesn't match. Walk through the code line by line and try again.",
    },
  },
};

export const PASSED_FEEDBACK: Localized = { ru: "Верно!", ky: "Туура!", en: "Correct!" };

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
export function checkAnswer(type: CheckableType, expected: unknown, given: unknown, locale: Locale = "ru"): CheckResult {
  const checker = CHECKERS[type];
  const parsed = checker.schema.safeParse(given);
  const passed = parsed.success && (checker.check as (e: unknown, g: unknown) => boolean)(expected, parsed.data);
  return { passed, feedback: pick(passed ? PASSED_FEEDBACK : checker.failed, locale) };
}

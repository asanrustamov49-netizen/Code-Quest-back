import { z } from "zod";
import type { Locale } from "../../i18n/locale";
import type { SandboxResult } from "../../plugins/sandbox";
import type { PublicTestResult } from "../../types/exercises";

export type { PublicTestResult };

/** `code` / `fix_bug`: код ученика (JavaScript). */
export const codeAnswerSchema = z.object({ code: z.string().max(20_000) });

const HIDDEN_TEST: Record<Locale, (n: number) => string> = {
  ru: (n) => `Скрытый тест ${n}`,
  ky: (n) => `Жашыруун тест ${n}`,
  en: (n) => `Hidden test ${n}`,
};

/**
 * Результаты тестов для клиента. `names` — имена тестов на языке запроса по номеру теста
 * (`trList(…, "tests", …)`); песочница и `submissions.result` работают с исходными (русскими).
 * Скрытые тесты только нумеруются.
 */
export function toPublicTests(result: SandboxResult, locale: Locale = "ru", names?: readonly string[]): PublicTestResult[] {
  let hiddenNo = 0;
  return result.tests.map((t, i) => {
    if (t.hidden) {
      hiddenNo += 1;
      return { name: HIDDEN_TEST[locale](hiddenNo), passed: t.passed, hidden: true };
    }
    return {
      name: names?.[i] ?? t.name,
      passed: t.passed,
      hidden: false,
      expected: t.expected,
      ...(t.actual === undefined ? {} : { actual: t.actual }),
      ...(t.error === undefined ? {} : { error: t.error }),
    };
  });
}

const FEEDBACK: Record<Locale, { passed: string; timeout: string; error: (e: string) => string; failed: (p: number, n: number) => string }> = {
  ru: {
    passed: "Все тесты пройдены!",
    timeout: "Код выполнялся слишком долго (больше 2 секунд). Проверь, нет ли бесконечного цикла.",
    error: (e) => `Ошибка в коде: ${e}`,
    failed: (p, n) => `Пройдено тестов: ${p} из ${n}.`,
  },
  ky: {
    passed: "Бардык тесттерден өттү!",
    timeout: "Код өтө узак иштеди (2 секунддан ашык). Чексиз цикл жокпу, текшерип көр.",
    error: (e) => `Коддо ката бар: ${e}`,
    failed: (p, n) => `Өткөн тесттер: ${n} ичинен ${p}.`,
  },
  en: {
    passed: "All tests passed!",
    timeout: "The code ran too long (over 2 seconds). Check for an infinite loop.",
    error: (e) => `Error in your code: ${e}`,
    failed: (p, n) => `Tests passed: ${p} of ${n}.`,
  },
};

export function codeFeedback(result: SandboxResult, locale: Locale = "ru"): string {
  const text = FEEDBACK[locale];
  switch (result.status) {
    case "passed":
      return text.passed;
    case "timeout":
      return text.timeout;
    case "error":
      return text.error(result.error ?? "Error");
    case "failed":
      return text.failed(result.tests.filter((t) => t.passed).length, result.tests.length);
  }
}

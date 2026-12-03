import { z } from "zod";
import type { SandboxResult } from "../../plugins/sandbox";
import type { PublicTestResult } from "../../types/exercises";

export type { PublicTestResult };

/** `code` / `fix_bug`: код ученика (JavaScript). */
export const codeAnswerSchema = z.object({ code: z.string().max(20_000) });


export function toPublicTests(result: SandboxResult): PublicTestResult[] {
  let hiddenNo = 0;
  return result.tests.map((t) => {
    if (t.hidden) {
      hiddenNo += 1;
      return { name: `Скрытый тест ${hiddenNo}`, passed: t.passed, hidden: true };
    }
    return {
      name: t.name,
      passed: t.passed,
      hidden: false,
      expected: t.expected,
      ...(t.actual === undefined ? {} : { actual: t.actual }),
      ...(t.error === undefined ? {} : { error: t.error }),
    };
  });
}

export function codeFeedback(result: SandboxResult): string {
  switch (result.status) {
    case "passed":
      return "Все тесты пройдены!";
    case "timeout":
      return "Код выполнялся слишком долго (больше 2 секунд). Проверь, нет ли бесконечного цикла.";
    case "error":
      return `Ошибка в коде: ${result.error ?? "Error"}`;
    case "failed": {
      const passed = result.tests.filter((t) => t.passed).length;
      return `Пройдено тестов: ${passed} из ${result.tests.length}.`;
    }
  }
}

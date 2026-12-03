import { isDeepStrictEqual } from "node:util";
import vm from "node:vm";
import type { TestCase } from "../../seeds/types";

/**
 * Только для тестов контента: выполняет НАШ код из seed-файлов (эталоны, стартовый код),
 * чтобы убедиться, что задачи решаемы. Это не песочница для кода пользователей — она будет в B6
 * и запускается в отдельном процессе.
 */

export type CaseResult = { name: string; passed: boolean; actual?: unknown; error?: string };

export function runTestCases(code: string, tests: TestCase[]): CaseResult[] {
  const context = vm.createContext({ console: { log: () => {} } });
  try {
    new vm.Script(code).runInContext(context, { timeout: 1000 });
  } catch (error) {
    return tests.map((test) => ({ name: test.name, passed: false, error: String(error) }));
  }

  return tests.map((test) => {
    try {
      const actual = normalize(new vm.Script(test.call).runInContext(context, { timeout: 1000 }));
      return { name: test.name, passed: isDeepStrictEqual(actual, test.expected), actual };
    } catch (error) {
      return { name: test.name, passed: false, error: String(error) };
    }
  });
}

/** Выполняет код и возвращает строки console.log через \n. */
export function captureOutput(code: string): string {
  const lines: string[] = [];
  const context = vm.createContext({ console: { log: (...args: unknown[]) => lines.push(args.map(String).join(" ")) } });
  new vm.Script(code).runInContext(context, { timeout: 1000 });
  return lines.join("\n");
}

/** Значения из другого vm-контекста имеют чужие прототипы — приводим к обычным через JSON. */
function normalize(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

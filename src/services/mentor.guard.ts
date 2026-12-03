import type { ExerciseType } from "../types/exercises";

/**
 * Проверка ответа AI перед отправкой ученику: не выдал ли наставник готовое решение.
 * Модель эталон не видит, но по условию может написать решение сама (особенно в коротких
 * заданиях). Эталон (`exercises.answer`) читает только сервер, в промпт он не попадает.
 *
 * Сравнение — после нормализации: без пробелов, переносов, `;`, с одинаковыми кавычками.
 * Так ловится то же решение, записанное в другом стиле, а не только дословная копия.
 */

/** Строка решения короче этого после нормализации (`}`, `x++`) не считается значимой. */
const MIN_LINE = 6;
/** Вывод `predict_output` короче этого не проверяется: совпадёт случайно («5», «true»). */
const MIN_OUTPUT = 8;
/** Доля значимых строк решения, начиная с которой ответ считается раскрывающим решение. */
const LEAK_SHARE = 0.8;

function normalize(text: string): string {
  return text.replace(/['`]/g, '"').replace(/[\s;]+/g, "");
}

function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

function solutionLeaks(solution: string, starterCode: string | null, reply: string): boolean {
  const code = stripComments(solution);
  const text = normalize(reply);
  const whole = normalize(code);
  if (whole.length >= MIN_LINE && text.includes(whole)) return true;

  // Строки, которых нет в стартовом коде: в fix_bug почти весь эталон совпадает с кодом ученика,
  // и цитата его же кода — не утечка. Утечка — исправленные / дописанные строки.
  const starter = normalize(stripComments(starterCode ?? ""));
  const lines = code
    .split("\n")
    .map(normalize)
    .filter((line) => line.length >= MIN_LINE && !/^[{}()[\],]*$/.test(line) && !starter.includes(line));
  if (lines.length === 0) return false;
  const found = lines.filter((line) => text.includes(line)).length;
  return found / lines.length >= LEAK_SHARE;
}

export function revealsSolution(type: ExerciseType, answer: unknown, starterCode: string | null, reply: string): boolean {
  if (typeof answer !== "object" || answer === null) return false;
  if (type === "code" || type === "fix_bug") {
    const { solution } = answer as { solution?: unknown };
    return typeof solution === "string" && solutionLeaks(solution, starterCode, reply);
  }
  if (type === "predict_output") {
    const { output } = answer as { output?: unknown };
    if (typeof output !== "string") return false;
    const expected = normalize(output);
    return expected.length >= MIN_OUTPUT && normalize(reply).includes(expected);
  }
  return false;
}

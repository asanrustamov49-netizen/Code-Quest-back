import { z } from "zod";

/** `predict_output`: что выведет программа, строки через `\n`. */
export const predictOutputAnswerSchema = z.object({ output: z.string().max(10_000) });

/** `\r\n` → `\n`, без пробелов в конце строк и пустых строк в начале и конце. */
export function normalizeOutput(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

export function checkPredictOutput(expected: { output: string }, given: z.infer<typeof predictOutputAnswerSchema>): boolean {
  return normalizeOutput(given.output) === normalizeOutput(expected.output);
}

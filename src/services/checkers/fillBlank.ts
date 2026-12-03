import { z } from "zod";

/** `fill_blank`: значения пропусков `___` по порядку. */
export const fillBlankAnswerSchema = z.object({ values: z.array(z.string().max(200)).max(20) });

/** Края обрезаются, любые подряд идущие пробельные символы → один пробел. Регистр не меняется. */
export function normalizeBlank(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export function checkFillBlank(expected: { values: string[] }, given: z.infer<typeof fillBlankAnswerSchema>): boolean {
  return (
    given.values.length === expected.values.length &&
    expected.values.every((value, i) => normalizeBlank(value) === normalizeBlank(given.values[i]!))
  );
}

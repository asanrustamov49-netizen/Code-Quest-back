import { z } from "zod";

/** `choice` и `concept`: номер выбранного варианта (с 0). */
export const choiceAnswerSchema = z.object({ index: z.number().int().min(0).max(100) });

export function checkChoice(expected: { index: number }, given: z.infer<typeof choiceAnswerSchema>): boolean {
  return given.index === expected.index;
}

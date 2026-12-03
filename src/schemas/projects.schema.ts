import { z } from "zod";

/** Отметки чек-листа по порядку пунктов; длину сверяет сервис (зависит от проекта). */
export const checklistBodySchema = z.object({
  done: z.array(z.boolean()).max(50),
});

/** Код проекта (JavaScript). */
export const completeBodySchema = z.object({
  code: z.string().min(1).max(20_000),
});

export type ChecklistBody = z.infer<typeof checklistBodySchema>;
export type CompleteBody = z.infer<typeof completeBodySchema>;

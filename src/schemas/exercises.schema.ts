import { z } from "zod";

/**
 * Тело submit. Форма `answer` зависит от типа задания и проверяется в сервисе
 * (схемы — в `services/checkers`), здесь — только что это объект.
 */
export const submitBodySchema = z.object({
  answer: z.custom<Record<string, unknown>>(
    (value) => typeof value === "object" && value !== null && !Array.isArray(value),
    "Ожидается объект с ответом",
  ),
});

export type SubmitBody = z.infer<typeof submitBodySchema>;

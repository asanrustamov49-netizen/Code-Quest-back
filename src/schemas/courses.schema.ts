import { z } from "zod";

/** Положительное целое в диапазоне PostgreSQL integer: `1`…`2147483647`, без знаков, дробей и ведущих нулей. */
export const courseIdParamsSchema = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,9}$/, "Ожидается целое положительное число")
    .transform(Number)
    .pipe(z.number().max(2_147_483_647)),
});

export type CourseIdParams = z.infer<typeof courseIdParamsSchema>;

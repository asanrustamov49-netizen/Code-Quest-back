import { z } from "zod";

/** `:id` контента: целое `1`…`2147483647` (PostgreSQL integer), без знаков, дробей и ведущих нулей. */
export const idParamsSchema = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,9}$/, "Ожидается целое положительное число")
    .transform(Number)
    .pipe(z.number().max(2_147_483_647)),
});

export type IdParams = z.infer<typeof idParamsSchema>;

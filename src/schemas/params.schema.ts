import { z } from "zod";
import { zodMessage } from "../i18n/messages";

const MAX_INT = 2_147_483_647;

/** id контента в строке (путь, query): целое `1`…`2147483647`, без знаков, дробей и ведущих нулей. */
export const contentIdString = z
  .string()
  .regex(/^[1-9]\d{0,9}$/, zodMessage("positiveInteger"))
  .transform(Number)
  .pipe(z.number().max(MAX_INT));

/** id контента числом в JSON-теле. */
export const contentIdNumber = z.number().int().min(1).max(MAX_INT);

/** `:id` контента (PostgreSQL integer). */
export const idParamsSchema = z.object({ id: contentIdString });

export type IdParams = z.infer<typeof idParamsSchema>;

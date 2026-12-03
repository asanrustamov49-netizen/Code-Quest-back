import { z } from "zod";
import { contentIdNumber } from "./params.schema";

/** Код ученика — тот же лимит, что у ответа с кодом (B6). */
const studentCode = z.string().max(20_000);

export const hintBodySchema = z.object({
  exerciseId: contentIdNumber,
  code: studentCode.optional(),
  error: z.string().max(2_000).optional(),
});

export type HintBody = z.infer<typeof hintBodySchema>;

export const explainBodySchema = z
  .object({
    lessonId: contentIdNumber.optional(),
    topic: z.string().trim().min(1).max(500).optional(),
    code: studentCode.optional(),
  })
  .refine((body) => body.lessonId !== undefined || body.topic !== undefined || body.code !== undefined, {
    message: "Укажите хотя бы одно поле: lessonId, topic или code",
  });

export type ExplainBody = z.infer<typeof explainBodySchema>;

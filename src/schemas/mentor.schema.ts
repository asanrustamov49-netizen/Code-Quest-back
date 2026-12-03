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

/** Лимиты диалога: API без состояния, историю присылает клиент — её размер ограничен. */
export const CHAT_HISTORY_LIMIT = 10;
const chatTurn = z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4_000) });

export const chatBodySchema = z
  .object({
    message: z.string().trim().min(1).max(2_000),
    history: z
      .array(chatTurn)
      .max(CHAT_HISTORY_LIMIT)
      .default([])
      .refine((turns) => turns.every((t, i) => t.role === (i % 2 === 0 ? "user" : "assistant")), {
        message: "История должна начинаться с user и чередовать user / assistant",
      })
      .refine((turns) => turns.length === 0 || turns[turns.length - 1]!.role === "assistant", {
        message: "Последняя реплика истории — ответ assistant: новый вопрос передаётся в message",
      }),
    exerciseId: contentIdNumber.optional(),
    lessonId: contentIdNumber.optional(),
    code: studentCode.optional(),
  })
  .refine((body) => body.exerciseId === undefined || body.lessonId === undefined, {
    message: "Укажите exerciseId или lessonId, не оба: урок задания определяется по нему",
    path: ["lessonId"],
  });

export type ChatBody = z.infer<typeof chatBodySchema>;

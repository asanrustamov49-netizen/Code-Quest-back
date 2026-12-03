import type { PoolClient } from "pg";
import { describeAiError, type AiClient, type AiRequest } from "../plugins/ai";
import type { Db } from "../plugins/db";
import { logger } from "../plugins/logger";
import type { ExplainBody, HintBody } from "../schemas/mentor.schema";
import type { ExerciseType } from "../types/exercises";
import type { ExplainResult, HintResult } from "../types/mentor";
import { AppError } from "../utils/AppError";
import { getLessonAccess } from "./courses.service";
import {
  buildExplainPrompt,
  buildHintPrompt,
  EXPLAIN_SYSTEM_PROMPT,
  fallbackHint,
  HINT_SYSTEM_PROMPT,
  hintLevel,
  MENTOR_DISCLAIMER,
} from "./mentor.prompts";

export type MentorService = ReturnType<typeof createMentorService>;

/** Колонки задания для наставника. `answer` не выбирается: модель его не должна видеть. */
type MentorExerciseRow = {
  lesson_id: number | null;
  type: ExerciseType;
  prompt: string;
  starter_code: string | null;
  options: { choices?: unknown; hints?: unknown } | null;
  tests: { name: string; call: string; expected: unknown; hidden?: boolean }[] | null;
  arena: boolean;
};

async function assertLessonOpen(client: PoolClient, userId: string, lessonId: number, notFoundMessage: string): Promise<void> {
  const access = await getLessonAccess(client, userId, lessonId);
  if (!access) throw new AppError(404, "NOT_FOUND", notFoundMessage);
  if (access.status === "locked") {
    throw new AppError(403, "LESSON_LOCKED", "Урок пока закрыт: сначала пройдите предыдущий");
  }
}

function stringArray(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : null;
}

/**
 * `ai` не задан — режим без AI: подсказки только заранее написанные, объяснения недоступны.
 * Вызов AI идёт **вне транзакции БД** (как песочница в B6): медленный ответ не держит соединение пула.
 */
export function createMentorService(db: Db, ai: AiClient | undefined) {
  async function askAi(request: AiRequest, endpoint: string): Promise<string | null> {
    if (!ai) return null;
    try {
      const text = (await ai.complete(request)).trim();
      if (text) return text;
      logger.error("AI Mentor: AI вернул пустой ответ", { endpoint });
      return null;
    } catch (error) {
      logger.error("AI Mentor: AI не ответил", { endpoint, ...describeAiError(error) });
      return null;
    }
  }

  async function hint(userId: string, body: HintBody): Promise<HintResult> {
    // Транзакция: задание → доступ к уроку → не арена → запись подсказки → уровень.
    // Подсказка выдаётся всегда (AI или запасная), поэтому запись до вызова AI безопасна.
    const { exercise, level } = await db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<MentorExerciseRow>(
        "select lesson_id, type, prompt, starter_code, options, tests, arena from exercises where id = $1",
        [body.exerciseId],
      );
      const row = rows[0];
      if (!row) throw new AppError(404, "NOT_FOUND", "Задание не найдено");
      if (row.lesson_id !== null) await assertLessonOpen(client, userId, row.lesson_id, "Задание не найдено");
      if (row.arena) {
        throw new AppError(403, "MENTOR_DISABLED", "В Code Arena подсказки AI-наставника недоступны — решите задачу самостоятельно");
      }

      await client.query("insert into hint_usage (user_id, exercise_id) values ($1, $2)", [userId, body.exerciseId]);
      const count = await client.query<{ n: number }>(
        "select count(*)::int as n from hint_usage where user_id = $1 and exercise_id = $2",
        [userId, body.exerciseId],
      );
      return { exercise: row, level: hintLevel(count.rows[0]?.n ?? 1) };
    });

    const prompt = buildHintPrompt(
      {
        type: exercise.type,
        prompt: exercise.prompt,
        starterCode: exercise.starter_code,
        choices: stringArray(exercise.options?.choices),
        publicTests: (exercise.tests ?? []).filter((t) => !t.hidden).map((t) => ({ name: t.name, call: t.call, expected: t.expected })),
      },
      level,
      body.code,
      body.error,
    );
    const text = await askAi({ system: HINT_SYSTEM_PROMPT, prompt }, "hint");
    if (text !== null) return { hint: text, level, source: "ai", disclaimer: MENTOR_DISCLAIMER };

    const hints = Array.isArray(exercise.options?.hints) ? exercise.options.hints : null;
    return { hint: fallbackHint(exercise.type, hints, level), level, source: "fallback", disclaimer: MENTOR_DISCLAIMER };
  }

  async function explain(userId: string, body: ExplainBody): Promise<ExplainResult> {
    let lesson: { title: string; contentMd: string } | undefined;
    if (body.lessonId !== undefined) {
      const lessonId = body.lessonId;
      lesson = await db.withUserContext(userId, async (client) => {
        await assertLessonOpen(client, userId, lessonId, "Урок не найден");
        const { rows } = await client.query<{ title: string; content_md: string }>("select title, content_md from lessons where id = $1", [
          lessonId,
        ]);
        return { title: rows[0]!.title, contentMd: rows[0]!.content_md };
      });
    }

    if (!ai) throw unavailable();
    const prompt = buildExplainPrompt({
      ...(lesson ? { lesson } : {}),
      ...(body.topic === undefined ? {} : { topic: body.topic }),
      ...(body.code === undefined ? {} : { code: body.code }),
    });
    const text = await askAi({ system: EXPLAIN_SYSTEM_PROMPT, prompt }, "explain");
    if (text === null) throw unavailable();
    return { explanation: text, source: "ai", disclaimer: MENTOR_DISCLAIMER };
  }

  return { hint, explain };
}

function unavailable(): AppError {
  return new AppError(503, "MENTOR_UNAVAILABLE", "AI-наставник сейчас недоступен. Попробуйте позже или перечитайте теорию урока.");
}

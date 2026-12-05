import type { PoolClient } from "pg";
import { trList, trText } from "../i18n/content";
import { pick, type Locale, type Localized } from "../i18n/locale";
import { MSG } from "../i18n/messages";
import { describeAiError, type AiClient, type AiRequest } from "../plugins/ai";
import type { Db } from "../plugins/db";
import { logger } from "../plugins/logger";
import type { ChatBody, ExplainBody, HintBody } from "../schemas/mentor.schema";
import type { ExerciseType } from "../types/exercises";
import type { ChatResult, ExplainResult, HintResult } from "../types/mentor";
import { AppError } from "../utils/AppError";
import { getLessonAccess } from "./courses.service";
import { revealsSolution } from "./mentor.guard";
import { explainError, offlineAnswer, reviewCode } from "./mentor.offline";
import {
  buildChatPrompt,
  buildExplainPrompt,
  buildHintPrompt,
  chatSystemPrompt,
  explainSystemPrompt,
  fallbackHint,
  hintLevel,
  hintSystemPrompt,
  MENTOR_DISCLAIMER,
  type HintExercise,
} from "./mentor.prompts";
import { testNames } from "./exercises.service";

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
  translations: unknown;
};

const EXERCISE_HINT: Localized = { ru: "Подсказка к заданию:", ky: "Тапшырма боюнча кеңеш:", en: "Hint for the exercise:" };

type LessonContext = { title: string; contentMd: string };

async function assertLessonOpen(client: PoolClient, userId: string, lessonId: number, notFoundMessage: Localized): Promise<void> {
  const access = await getLessonAccess(client, userId, lessonId);
  if (!access) throw new AppError(404, "NOT_FOUND", notFoundMessage);
  if (access.status === "locked") {
    throw new AppError(403, "LESSON_LOCKED", MSG.lessonLocked);
  }
}

/** Задание для наставника: 404 / 403 по доступу к уроку, задача Code Arena → 403 MENTOR_DISABLED. */
async function loadExercise(client: PoolClient, userId: string, exerciseId: number): Promise<MentorExerciseRow> {
  const { rows } = await client.query<MentorExerciseRow>(
    "select lesson_id, type, prompt, starter_code, options, tests, arena, translations from exercises where id = $1",
    [exerciseId],
  );
  const row = rows[0];
  if (!row) throw new AppError(404, "NOT_FOUND", MSG.exerciseNotFound);
  if (row.lesson_id !== null) await assertLessonOpen(client, userId, row.lesson_id, MSG.exerciseNotFound);
  if (row.arena) {
    throw new AppError(403, "MENTOR_DISABLED", MSG.mentorDisabled);
  }
  return row;
}

/** Урок на языке запроса: его видят и модель, и офлайн-режим. */
async function loadLesson(client: PoolClient, lessonId: number, locale: Locale): Promise<LessonContext> {
  const { rows } = await client.query<{ title: string; content_md: string; translations: unknown }>(
    "select title, content_md, translations from lessons where id = $1",
    [lessonId],
  );
  const row = rows[0]!;
  return {
    title: trText(row.translations, locale, "title", row.title),
    contentMd: trText(row.translations, locale, "contentMd", row.content_md),
  };
}

/**
 * Эталон задания — только для проверки ответа AI (`revealsSolution`). Отдельным запросом, чтобы
 * он не попал в данные для промпта: модель его не видит.
 */
async function loadAnswer(client: PoolClient, exerciseId: number): Promise<unknown> {
  const { rows } = await client.query<{ answer: unknown }>("select answer from exercises where id = $1", [exerciseId]);
  return rows[0]?.answer ?? null;
}

function stringArray(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : null;
}

/** Задание для промпта на языке запроса: без ответа и скрытых тестов. */
function toHintExercise(row: MentorExerciseRow, locale: Locale): HintExercise {
  const choices = stringArray(row.options?.choices);
  const tests = row.tests ?? [];
  const names = testNames(tests, row.translations, locale);
  return {
    type: row.type,
    prompt: trText(row.translations, locale, "prompt", row.prompt),
    starterCode: row.starter_code,
    choices: choices ? trList(row.translations, locale, "choices", choices) : null,
    publicTests: tests.flatMap((t, i) => (t.hidden ? [] : [{ name: names[i]!, call: t.call, expected: t.expected }])),
  };
}

/** Заранее написанные подсказки задания на языке запроса (`translations.<язык>.hints`, иначе русские). */
function exerciseHints(row: MentorExerciseRow, locale: Locale): string[] | null {
  const ru = stringArray(row.options?.hints);
  return ru ? trList(row.translations, locale, "hints", ru) : null;
}

/**
 * Наставник отвечает **всегда**: при заданном `ai` — моделью, а если AI не настроен или не ответил —
 * в офлайн-режиме (`source: "fallback"`): заранее написанные подсказки, разбор частых ошибок
 * JavaScript, теория урока. Вызов AI идёт **вне транзакции БД** (как песочница в B6).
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
      // Подробности по каждому провайдеру пишет цепочка (plugins/aiProviders.ts); здесь — итог.
      logger.error("AI Mentor: AI не ответил — ответ из офлайн-режима", { endpoint, ...describeAiError(error) });
      return null;
    }
  }

  /** Ответ AI, раскрывающий готовое решение задания, отбрасывается: ученик получит офлайн-подсказку. */
  function guard(text: string | null, exercise: MentorExerciseRow, answer: unknown, endpoint: string): string | null {
    if (text === null || !revealsSolution(exercise.type, answer, exercise.starter_code, text)) return text;
    logger.warn("AI Mentor: ответ AI раскрывал решение задания — заменён офлайн-подсказкой", { endpoint });
    return null;
  }

  async function hint(userId: string, body: HintBody, locale: Locale): Promise<HintResult> {
    const disclaimer = pick(MENTOR_DISCLAIMER, locale);
    // Транзакция: задание → доступ к уроку → не арена → запись подсказки → уровень.
    // Подсказка выдаётся всегда (AI или офлайн), поэтому запись до вызова AI безопасна.
    const { exercise, answer, level } = await db.withUserContext(userId, async (client) => {
      const row = await loadExercise(client, userId, body.exerciseId);
      await client.query("insert into hint_usage (user_id, exercise_id) values ($1, $2)", [userId, body.exerciseId]);
      const count = await client.query<{ n: number }>(
        "select count(*)::int as n from hint_usage where user_id = $1 and exercise_id = $2",
        [userId, body.exerciseId],
      );
      return { exercise: row, answer: await loadAnswer(client, body.exerciseId), level: hintLevel(count.rows[0]?.n ?? 1) };
    });

    const prompt = buildHintPrompt(toHintExercise(exercise, locale), level, body.code, body.error);
    const text = guard(await askAi({ system: hintSystemPrompt(locale), prompt }, "hint"), exercise, answer, "hint");
    if (text !== null) return { hint: text, level, source: "ai", disclaimer };

    // Офлайн: что значит ошибка ученика + явные промахи в коде + подсказка уровня.
    const parts = [
      ...(body.error ? [explainError(body.error, locale)].filter((t): t is string => t !== null) : []),
      ...(body.code ? reviewCode(body.code, locale) : []),
      fallbackHint(exercise.type, exerciseHints(exercise, locale), level, locale),
    ];
    return { hint: parts.join("\n\n"), level, source: "fallback", disclaimer };
  }

  async function explain(userId: string, body: ExplainBody, locale: Locale): Promise<ExplainResult> {
    const disclaimer = pick(MENTOR_DISCLAIMER, locale);
    let lesson: LessonContext | undefined;
    if (body.lessonId !== undefined) {
      const lessonId = body.lessonId;
      lesson = await db.withUserContext(userId, async (client) => {
        await assertLessonOpen(client, userId, lessonId, MSG.lessonNotFound);
        return loadLesson(client, lessonId, locale);
      });
    }

    const prompt = buildExplainPrompt({
      ...(lesson ? { lesson } : {}),
      ...(body.topic === undefined ? {} : { topic: body.topic }),
      ...(body.code === undefined ? {} : { code: body.code }),
    });
    const text = await askAi({ system: explainSystemPrompt(locale), prompt }, "explain");
    if (text !== null) return { explanation: text, source: "ai", disclaimer };

    const explanation = offlineAnswer({
      ...(lesson ? { lesson } : {}),
      ...(body.topic === undefined ? {} : { question: body.topic }),
      ...(body.code === undefined ? {} : { code: body.code }),
    }, locale);
    return { explanation, source: "fallback", disclaimer };
  }

  /**
   * Диалог с наставником. Вопрос по заданию — это помощь с заданием: один раз записывается в
   * `hint_usage` (снимает бонус XP за решение без подсказок), уровень подсказок не повышает.
   */
  async function chat(userId: string, body: ChatBody, locale: Locale): Promise<ChatResult> {
    const disclaimer = pick(MENTOR_DISCLAIMER, locale);
    const context = await db.withUserContext(userId, async (client) => {
      if (body.exerciseId !== undefined) {
        const row = await loadExercise(client, userId, body.exerciseId);
        await client.query(
          `insert into hint_usage (user_id, exercise_id)
           select $1, $2 where not exists (select 1 from hint_usage where user_id = $1 and exercise_id = $2)`,
          [userId, body.exerciseId],
        );
        const lesson = row.lesson_id === null ? undefined : await loadLesson(client, row.lesson_id, locale);
        return { exercise: row, answer: await loadAnswer(client, body.exerciseId), lesson };
      }
      if (body.lessonId !== undefined) {
        await assertLessonOpen(client, userId, body.lessonId, MSG.lessonNotFound);
        return { exercise: undefined, answer: null, lesson: await loadLesson(client, body.lessonId, locale) };
      }
      return { exercise: undefined, answer: null, lesson: undefined };
    });

    const prompt = buildChatPrompt({
      message: body.message,
      ...(context.lesson ? { lesson: context.lesson } : {}),
      ...(context.exercise ? { exercise: toHintExercise(context.exercise, locale) } : {}),
      ...(body.code === undefined ? {} : { code: body.code }),
    });
    const aiReply = await askAi({ system: chatSystemPrompt(locale), prompt, history: body.history }, "chat");
    const text = context.exercise ? guard(aiReply, context.exercise, context.answer, "chat") : aiReply;
    if (text !== null) return { reply: text, source: "ai", disclaimer };

    let reply = offlineAnswer({
      question: body.message,
      ...(context.lesson ? { lesson: context.lesson } : {}),
      ...(body.code === undefined ? {} : { code: body.code }),
    }, locale);
    if (context.exercise) {
      const hints = exerciseHints(context.exercise, locale);
      reply += `\n\n${pick(EXERCISE_HINT, locale)} ${fallbackHint(context.exercise.type, hints, 1, locale)}`;
    }
    return { reply, source: "fallback", disclaimer };
  }

  return { hint, explain, chat };
}

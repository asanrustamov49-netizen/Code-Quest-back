import { trText } from "../i18n/content";
import type { Locale } from "../i18n/locale";
import { MSG, reviewLocked } from "../i18n/messages";
import type { Db } from "../plugins/db";
import type { ArenaTask, ExerciseReview } from "../types/exercises";
import { AppError } from "../utils/AppError";
import { assertLessonOpen, EXERCISE_COLUMNS, testNames, toExercise, type ExerciseRow } from "./exercises.service";

export type ArenaService = ReturnType<typeof createArenaService>;

/** Разбор открывается после верного решения или стольких попыток. */
export const REVIEW_AFTER_ATTEMPTS = 3;

/** Попытки пользователя по заданию (`submissions` — только свои: `where user_id`, RLS — второй уровень). */
const ATTEMPTS_SELECT = `
  (select count(*) from submissions s where s.user_id = $1 and s.exercise_id = e.id)::int as attempts,
  exists (select 1 from submissions s where s.user_id = $1 and s.exercise_id = e.id and s.status = 'passed') as solved`;

type Attempts = { attempts: number; solved: boolean };

function reviewAvailable({ attempts, solved }: Attempts): boolean {
  return solved || attempts >= REVIEW_AFTER_ATTEMPTS;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function createArenaService(db: Db) {
  /** Задачи Arena вне уроков — открыты всем, без прохождения курса. */
  async function listArena(userId: string, locale: Locale): Promise<ArenaTask[]> {
    return db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<ExerciseRow & Attempts>(
        `select ${EXERCISE_COLUMNS}, ${ATTEMPTS_SELECT}
           from exercises e
          where e.arena and e.lesson_id is null
          order by e.position, e.id`,
        [userId],
      );
      return rows.map((row) => ({
        ...toExercise(row, locale),
        solved: row.solved,
        attempts: row.attempts,
        reviewAvailable: reviewAvailable(row),
      }));
    });
  }

  /** Эталон, объяснение и все тесты (включая скрытые) — только для Arena и только после решения / 3 попыток. */
  async function getReview(userId: string, exerciseId: number, locale: Locale): Promise<ExerciseReview> {
    return db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<
        {
          lesson_id: number | null;
          arena: boolean;
          answer: Record<string, unknown> | null;
          tests: ExerciseRow["tests"];
          translations: unknown;
        } & Attempts
      >(`select e.lesson_id, e.arena, e.answer, e.tests, e.translations, ${ATTEMPTS_SELECT} from exercises e where e.id = $2`, [
        userId,
        exerciseId,
      ]);
      const row = rows[0];
      if (!row || !row.arena) throw new AppError(404, "NOT_FOUND", MSG.reviewArenaOnly);
      await assertLessonOpen(client, userId, row.lesson_id);
      if (!reviewAvailable(row)) {
        throw new AppError(403, "REVIEW_LOCKED", reviewLocked(REVIEW_AFTER_ATTEMPTS));
      }
      const tests = row.tests ?? [];
      const names = testNames(tests, row.translations, locale);
      const explanation = stringOrNull(row.answer?.explanation);
      return {
        exerciseId,
        solution: stringOrNull(row.answer?.solution),
        // Перевод разбора — в translations (поле explanation), русский — в answer.
        explanation: explanation === null ? null : trText(row.translations, locale, "explanation", explanation),
        tests: tests.map((t, i) => ({ name: names[i]!, call: t.call, expected: t.expected, hidden: t.hidden === true })),
      };
    });
  }

  return { listArena, getReview };
}

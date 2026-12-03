import type { PoolClient } from "pg";
import type { Db } from "../plugins/db";
import type { Exercise, ExerciseType, PublicTestCase, SubmitResult } from "../types/exercises";
import { AppError } from "../utils/AppError";
import { answerSchemaFor, checkAnswer, isCheckableType } from "./checkers";
import { getLessonAccess } from "./courses.service";
import { completeLessonIfSolved, startLesson } from "./progress.service";

export type ExercisesService = ReturnType<typeof createExercisesService>;

/** Колонки для клиента. `answer` здесь нет намеренно: он читается только в submit. */
export const EXERCISE_COLUMNS = "e.id, e.lesson_id, e.slug, e.type, e.position, e.xp_reward, e.prompt, e.starter_code, e.options, e.tests";

export type ExerciseRow = {
  id: number;
  lesson_id: number;
  slug: string;
  type: ExerciseType;
  position: number;
  xp_reward: number;
  prompt: string;
  starter_code: string | null;
  options: { choices?: unknown } | null;
  tests: { name: string; call: string; expected: unknown; hidden?: boolean }[] | null;
};

/** Белый список полей: из `options` — только `choices`, из `tests` — только открытые. */
export function toExercise(row: ExerciseRow): Exercise {
  const choices = Array.isArray(row.options?.choices) ? (row.options.choices as string[]) : null;
  const tests: PublicTestCase[] | null = row.tests
    ? row.tests.filter((t) => !t.hidden).map((t) => ({ name: t.name, call: t.call, expected: t.expected }))
    : null;
  return {
    id: row.id,
    lessonId: row.lesson_id,
    slug: row.slug,
    type: row.type,
    position: row.position,
    xpReward: row.xp_reward,
    prompt: row.prompt,
    starterCode: row.starter_code,
    choices,
    tests,
  };
}

/** 404 / 403 по доступу к уроку задания. */
async function assertLessonOpen(client: PoolClient, userId: string, lessonId: number): Promise<void> {
  const access = await getLessonAccess(client, userId, lessonId);
  if (!access) throw notFound();
  if (access.status === "locked") {
    throw new AppError(403, "LESSON_LOCKED", "Урок пока закрыт: сначала пройдите предыдущий");
  }
}

function notFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Задание не найдено");
}

export function createExercisesService(db: Db) {
  async function getExercise(userId: string, exerciseId: number): Promise<Exercise> {
    return db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<ExerciseRow>(`select ${EXERCISE_COLUMNS} from exercises e where e.id = $1`, [exerciseId]);
      const row = rows[0];
      if (!row) throw notFound();
      await assertLessonOpen(client, userId, row.lesson_id);
      return toExercise(row);
    });
  }

  /** Проверка ответа, запись попытки и завершение урока (B5) — в одной транзакции (сюда же встанет начисление XP, B7). */
  async function submit(userId: string, exerciseId: number, answer: Record<string, unknown>): Promise<SubmitResult> {
    return db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<{ lesson_id: number; type: ExerciseType; answer: unknown }>(
        "select e.lesson_id, e.type, e.answer from exercises e where e.id = $1",
        [exerciseId],
      );
      const row = rows[0];
      if (!row) throw notFound();
      await assertLessonOpen(client, userId, row.lesson_id);

      if (!isCheckableType(row.type)) {
        throw new AppError(501, "NOT_IMPLEMENTED", "Проверка кода пока недоступна — она появится в ближайшем обновлении");
      }

      const parsed = answerSchemaFor(row.type).safeParse(answer);
      if (!parsed.success) {
        const details = parsed.error.issues.map((issue) => ({
          path: ["body", "answer", ...issue.path].map(String).join("."),
          message: issue.message,
        }));
        throw new AppError(400, "VALIDATION_ERROR", "Некорректные данные запроса", details);
      }

      const result = checkAnswer(row.type, row.answer, parsed.data);
      const status = result.passed ? "passed" : "failed";
      await startLesson(client, userId, row.lesson_id);
      await client.query(
        "insert into submissions (user_id, exercise_id, answer, status) values ($1, $2, $3::jsonb, $4)",
        [userId, exerciseId, JSON.stringify(parsed.data), status],
      );

      const lessonCompleted = result.passed && (await completeLessonIfSolved(client, userId, row.lesson_id));

      return { status, passed: result.passed, feedback: result.feedback, lessonCompleted, xpAwarded: 0, newAchievements: [] };
    });
  }

  return { getExercise, submit };
}

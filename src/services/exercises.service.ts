import type { PoolClient } from "pg";
import type { Db } from "../plugins/db";
import type { Exercise, ExerciseType, PublicTestCase, SubmissionStatus, SubmitResult } from "../types/exercises";
import { AppError } from "../utils/AppError";
import { SandboxBusyError, type Sandbox, type SandboxResult, type TestCase } from "../plugins/sandbox";
import { answerSchemaFor, checkAnswer, isCheckableType } from "./checkers";
import { codeAnswerSchema, codeFeedback, toPublicTests, type PublicTestResult } from "./checkers/code";
import { getLessonAccess } from "./courses.service";
import { applyReward, type Clock } from "./gamification.service";
import { completeLessonIfSolved, startLesson } from "./progress.service";

export type ExercisesService = ReturnType<typeof createExercisesService>;

/** Колонки для клиента. `answer` здесь нет намеренно: он читается только в submit. */
export const EXERCISE_COLUMNS = "e.id, e.lesson_id, e.slug, e.type, e.position, e.xp_reward, e.prompt, e.starter_code, e.options, e.tests";

export type ExerciseRow = {
  id: number;
  /** `null` — задача Code Arena вне уроков (B9). */
  lesson_id: number | null;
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

/** 404 / 403 по доступу к уроку задания. Задача Arena без урока (`lessonId = null`) открыта всем. */
export async function assertLessonOpen(client: PoolClient, userId: string, lessonId: number | null): Promise<void> {
  if (lessonId === null) return;
  const access = await getLessonAccess(client, userId, lessonId);
  if (!access) throw notFound();
  if (access.status === "locked") {
    throw new AppError(403, "LESSON_LOCKED", "Урок пока закрыт: сначала пройдите предыдущий");
  }
}

function notFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Задание не найдено");
}

function validationError(issues: readonly { path: readonly PropertyKey[]; message: string }[]): AppError {
  const details = issues.map((issue) => ({
    path: ["body", "answer", ...issue.path].map(String).join("."),
    message: issue.message,
  }));
  return new AppError(400, "VALIDATION_ERROR", "Некорректные данные запроса", details);
}

/** Прогон кода в песочнице (задания и проекты): переполненная очередь → `503 SANDBOX_BUSY`. */
export async function runInSandbox(sandbox: Sandbox, code: string, tests: TestCase[]): Promise<SandboxResult> {
  try {
    return await sandbox.runTests(code, tests);
  } catch (error) {
    if (error instanceof SandboxBusyError) {
      throw new AppError(503, "SANDBOX_BUSY", "Сейчас проверяется много решений. Попробуйте через несколько секунд.");
    }
    throw error;
  }
}

type CheckedAnswer = {
  status: SubmissionStatus;
  feedback: string;
  answer: unknown;
  /** Результат песочницы для submissions.result (только code / fix_bug). */
  result?: unknown;
  tests?: PublicTestResult[];
  output?: string;
};

export function createExercisesService(db: Db, sandbox: Sandbox, clock: Clock) {
  async function getExercise(userId: string, exerciseId: number): Promise<Exercise> {
    return db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<ExerciseRow>(`select ${EXERCISE_COLUMNS} from exercises e where e.id = $1`, [exerciseId]);
      const row = rows[0];
      if (!row) throw notFound();
      await assertLessonOpen(client, userId, row.lesson_id);
      return toExercise(row);
    });
  }

  /**
   * Три шага: (1) задание, доступ и форма ответа — транзакция; (2) проверка — для кода в песочнице,
   * **вне транзакции**, чтобы зависший запуск не держал соединение пула; (3) запись попытки и
   * завершение урока (B5) и начисление XP / серии / достижений (B7) — транзакция.
   */
  async function submit(userId: string, exerciseId: number, answer: Record<string, unknown>): Promise<SubmitResult> {
    const exercise = await db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<{
        lesson_id: number | null;
        type: ExerciseType;
        answer: unknown;
        tests: TestCase[] | null;
        xp_reward: number;
        lesson_xp_reward: number | null;
      }>(
        `select e.lesson_id, e.type, e.answer, e.tests, e.xp_reward, l.xp_reward as lesson_xp_reward
           from exercises e left join lessons l on l.id = e.lesson_id
          where e.id = $1`,
        [exerciseId],
      );
      const row = rows[0];
      if (!row) throw notFound();
      await assertLessonOpen(client, userId, row.lesson_id);
      return row;
    });

    let checked: CheckedAnswer;
    if (isCheckableType(exercise.type)) {
      const parsed = answerSchemaFor(exercise.type).safeParse(answer);
      if (!parsed.success) throw validationError(parsed.error.issues);
      const result = checkAnswer(exercise.type, exercise.answer, parsed.data);
      checked = { status: result.passed ? "passed" : "failed", feedback: result.feedback, answer: parsed.data };
    } else {
      const parsed = codeAnswerSchema.safeParse(answer);
      if (!parsed.success) throw validationError(parsed.error.issues);
      const run = await runInSandbox(sandbox, parsed.data.code, exercise.tests ?? []);
      checked = {
        status: run.status,
        feedback: codeFeedback(run),
        answer: parsed.data,
        result: run,
        tests: toPublicTests(run),
        output: run.output,
      };
    }

    const passed = checked.status === "passed";
    const lessonId = exercise.lesson_id;
    const { lessonCompleted, reward } = await db.withUserContext(userId, async (client) => {
      if (lessonId !== null) await startLesson(client, userId, lessonId);
      await client.query(
        "insert into submissions (user_id, exercise_id, answer, status, result) values ($1, $2, $3::jsonb, $4, $5::jsonb)",
        [userId, exerciseId, JSON.stringify(checked.answer), checked.status, checked.result === undefined ? null : JSON.stringify(checked.result)],
      );
      if (!passed) return { lessonCompleted: false, reward: { xpAwarded: 0, levelUp: false, newAchievements: [] } };

      // Задача Arena (без урока) урок не завершает.
      const completed = lessonId !== null && (await completeLessonIfSolved(client, userId, lessonId));
      const reward = await applyReward(client, userId, clock(), {
        exercise: { id: exerciseId, xpReward: exercise.xp_reward },
        ...(completed && lessonId !== null ? { lesson: { id: lessonId, xpReward: exercise.lesson_xp_reward ?? 0 } } : {}),
        activity: true,
      });
      return { lessonCompleted: completed, reward };
    });

    return {
      status: checked.status,
      passed,
      feedback: checked.feedback,
      ...(checked.tests === undefined ? {} : { tests: checked.tests, output: checked.output ?? "" }),
      lessonCompleted,
      ...reward,
    };
  }

  return { getExercise, submit };
}

import type { PoolClient } from "pg";
import { trList, trText } from "../i18n/content";
import type { Locale } from "../i18n/locale";
import { MSG } from "../i18n/messages";
import { validationError, zodParseOptions } from "../i18n/zod";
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
/** `translations` нужен для условия, вариантов и имён тестов; из него берутся только эти поля. */
export const EXERCISE_COLUMNS =
  "e.id, e.lesson_id, e.slug, e.type, e.position, e.xp_reward, e.prompt, e.starter_code, e.options, e.tests, e.translations";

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
  translations: unknown;
};

/**
 * Белый список полей: из `options` — только `choices`, из `tests` — только открытые, из `translations` —
 * только условие, варианты и имена тестов (подсказки и разбор Arena там тоже лежат — их здесь нет).
 */
export function toExercise(row: ExerciseRow, locale: Locale): Exercise {
  const ruChoices = Array.isArray(row.options?.choices) ? (row.options.choices as string[]) : null;
  const choices = ruChoices ? trList(row.translations, locale, "choices", ruChoices) : null;
  const tests: PublicTestCase[] | null = row.tests ? publicTests(row.tests, row.translations, locale) : null;
  return {
    id: row.id,
    lessonId: row.lesson_id,
    slug: row.slug,
    type: row.type,
    position: row.position,
    xpReward: row.xp_reward,
    prompt: trText(row.translations, locale, "prompt", row.prompt),
    starterCode: row.starter_code,
    choices,
    tests,
  };
}

/** Открытые тесты с именами на языке запроса (имена сопоставляются по номеру среди всех тестов). */
export function publicTests(
  tests: readonly { name: string; call: string; expected: unknown; hidden?: boolean }[],
  translations: unknown,
  locale: Locale,
): PublicTestCase[] {
  const names = testNames(tests, translations, locale);
  return tests.flatMap((t, i) => (t.hidden ? [] : [{ name: names[i]!, call: t.call, expected: t.expected }]));
}

/** Имена всех тестов (включая скрытые) на языке запроса — по номеру теста. */
export function testNames(tests: readonly { name: string }[], translations: unknown, locale: Locale): string[] {
  return trList(
    translations,
    locale,
    "tests",
    tests.map((t) => t.name),
  );
}

/** 404 / 403 по доступу к уроку задания. Задача Arena без урока (`lessonId = null`) открыта всем. */
export async function assertLessonOpen(client: PoolClient, userId: string, lessonId: number | null): Promise<void> {
  if (lessonId === null) return;
  const access = await getLessonAccess(client, userId, lessonId);
  if (!access) throw notFound();
  if (access.status === "locked") {
    throw new AppError(403, "LESSON_LOCKED", MSG.lessonLocked);
  }
}

function notFound(): AppError {
  return new AppError(404, "NOT_FOUND", MSG.exerciseNotFound);
}

/** Прогон кода в песочнице (задания и проекты): переполненная очередь → `503 SANDBOX_BUSY`. */
export async function runInSandbox(sandbox: Sandbox, code: string, tests: TestCase[]): Promise<SandboxResult> {
  try {
    return await sandbox.runTests(code, tests);
  } catch (error) {
    if (error instanceof SandboxBusyError) {
      throw new AppError(503, "SANDBOX_BUSY", MSG.sandboxBusy);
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
  async function getExercise(userId: string, exerciseId: number, locale: Locale): Promise<Exercise> {
    return db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<ExerciseRow>(`select ${EXERCISE_COLUMNS} from exercises e where e.id = $1`, [exerciseId]);
      const row = rows[0];
      if (!row) throw notFound();
      await assertLessonOpen(client, userId, row.lesson_id);
      return toExercise(row, locale);
    });
  }

  /**
   * Три шага: (1) задание, доступ и форма ответа — транзакция; (2) проверка — для кода в песочнице,
   * **вне транзакции**, чтобы зависший запуск не держал соединение пула; (3) запись попытки и
   * завершение урока (B5) и начисление XP / серии / достижений (B7) — транзакция.
   */
  async function submit(userId: string, exerciseId: number, answer: Record<string, unknown>, locale: Locale): Promise<SubmitResult> {
    const exercise = await db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<{
        lesson_id: number | null;
        type: ExerciseType;
        answer: unknown;
        tests: TestCase[] | null;
        xp_reward: number;
        lesson_xp_reward: number | null;
        translations: unknown;
      }>(
        `select e.lesson_id, e.type, e.answer, e.tests, e.xp_reward, e.translations, l.xp_reward as lesson_xp_reward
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
      const parsed = answerSchemaFor(exercise.type).safeParse(answer, zodParseOptions(locale));
      if (!parsed.success) throw validationError(["body", "answer"], parsed.error.issues, locale);
      const result = checkAnswer(exercise.type, exercise.answer, parsed.data, locale);
      checked = { status: result.passed ? "passed" : "failed", feedback: result.feedback, answer: parsed.data };
    } else {
      const parsed = codeAnswerSchema.safeParse(answer, zodParseOptions(locale));
      if (!parsed.success) throw validationError(["body", "answer"], parsed.error.issues, locale);
      const tests = exercise.tests ?? [];
      // Песочница и submissions.result — с исходными тестами; язык — только в ответе клиенту.
      const run = await runInSandbox(sandbox, parsed.data.code, tests);
      checked = {
        status: run.status,
        feedback: codeFeedback(run, locale),
        answer: parsed.data,
        result: run,
        tests: toPublicTests(run, locale, testNames(tests, exercise.translations, locale)),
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
        locale,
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

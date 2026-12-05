import type { PoolClient } from "pg";
import type { Locale } from "../i18n/locale";
import { MSG } from "../i18n/messages";
import type { Db } from "../plugins/db";
import type { LessonCompleteResult, Progress } from "../types/progress";
import { AppError } from "../utils/AppError";
import { getCourseLessonStatuses, getLessonAccess, progressPercent } from "./courses.service";
import { applyReward, type Clock } from "./gamification.service";

export type ProgressService = ReturnType<typeof createProgressService>;

/**
 * Отмечает урок начатым (в транзакции submit, до записи попытки). Upsert с настоящим UPDATE —
 * берёт блокировку строки, поэтому параллельные попытки в одном уроке выполняются по очереди.
 */
export async function startLesson(client: PoolClient, userId: string, lessonId: number): Promise<void> {
  await client.query(
    `insert into user_progress (user_id, lesson_id, status) values ($1, $2, 'in_progress')
     on conflict (user_id, lesson_id) do update set status = user_progress.status`,
    [userId, lessonId],
  );
}

/**
 * После верной попытки: если по каждому заданию урока есть верная попытка пользователя —
 * завершает урок. `true` — урок завершён именно сейчас.
 */
export async function completeLessonIfSolved(client: PoolClient, userId: string, lessonId: number): Promise<boolean> {
  const { rows } = await client.query<{ unsolved: number }>(
    `select count(*)::int as unsolved
       from exercises e
      where e.lesson_id = $2
        and not exists (
          select 1 from submissions s
           where s.user_id = $1 and s.exercise_id = e.id and s.status = 'passed'
        )`,
    [userId, lessonId],
  );
  if (rows[0]!.unsolved > 0) return false;

  const { rowCount } = await client.query(
    `update user_progress set status = 'completed', completed_at = now()
      where user_id = $1 and lesson_id = $2 and status <> 'completed'`,
    [userId, lessonId],
  );
  return (rowCount ?? 0) > 0;
}

async function nextLessonId(client: PoolClient, userId: string, courseId: number): Promise<number | null> {
  const lessons = await getCourseLessonStatuses(client, userId, courseId);
  return lessons.find((l) => l.status === "current")?.id ?? null;
}

export function createProgressService(db: Db, clock: Clock) {
  async function getProgress(userId: string, courseId?: number): Promise<Progress> {
    return db.withUserContext(userId, async (client) => {
      const course = await client.query<{ id: number }>(
        courseId === undefined
          ? "select id from courses where is_published order by id limit 1"
          : "select id from courses where id = $1 and is_published",
        courseId === undefined ? [] : [courseId],
      );
      const id = course.rows[0]?.id;
      if (id === undefined) throw new AppError(404, "NOT_FOUND", MSG.courseNotFound);

      const lessons = await getCourseLessonStatuses(client, userId, id);
      const completed = lessons.filter((l) => l.status === "completed").map((l) => l.id);

      const last = await client.query<{ lesson_id: number }>(
        `select p.lesson_id
           from user_progress p
           join lessons l on l.id = p.lesson_id
           join modules m on m.id = l.module_id
          where p.user_id = $1 and m.course_id = $2
          order by greatest(p.started_at, coalesce(p.completed_at, p.started_at)) desc,
                   m.position desc, l.position desc
          limit 1`,
        [userId, id],
      );

      return {
        courseId: id,
        percent: progressPercent(completed.length, lessons.length),
        completedLessons: completed,
        lastLessonId: last.rows[0]?.lesson_id ?? null,
        nextLessonId: lessons.find((l) => l.status === "current")?.id ?? null,
      };
    });
  }

  /**
   * Завершает урок без заданий. Идемпотентно: повторный вызов не меняет `completed_at` и не даёт XP
   * (XP урока — один раз, журнал xp_events).
   */
  async function completeTheoryLesson(userId: string, lessonId: number, locale: Locale): Promise<LessonCompleteResult> {
    return db.withUserContext(userId, async (client) => {
      const access = await getLessonAccess(client, userId, lessonId);
      if (!access) throw new AppError(404, "NOT_FOUND", MSG.lessonNotFound);
      if (access.status === "locked") {
        throw new AppError(403, "LESSON_LOCKED", MSG.lessonLocked);
      }

      const exercises = await client.query("select 1 from exercises where lesson_id = $1 limit 1", [lessonId]);
      if (exercises.rowCount) {
        throw new AppError(409, "LESSON_HAS_EXERCISES", MSG.lessonHasExercises);
      }

      await client.query(
        `insert into user_progress (user_id, lesson_id, status, completed_at) values ($1, $2, 'completed', now())
         on conflict (user_id, lesson_id) do update
           set status = 'completed', completed_at = coalesce(user_progress.completed_at, now())`,
        [userId, lessonId],
      );

      const lesson = await client.query<{ xp_reward: number }>("select xp_reward from lessons where id = $1", [lessonId]);
      const reward = await applyReward(client, userId, clock(), {
        lesson: { id: lessonId, xpReward: lesson.rows[0]!.xp_reward },
        activity: false,
        locale,
      });

      return { lessonId, status: "completed", nextLessonId: await nextLessonId(client, userId, access.courseId), ...reward };
    });
  }

  return { getProgress, completeTheoryLesson };
}

import { trText } from "../i18n/content";
import type { Locale } from "../i18n/locale";
import { MSG } from "../i18n/messages";
import type { Db } from "../plugins/db";
import type { Lesson } from "../types/exercises";
import { AppError } from "../utils/AppError";
import { getLessonAccess } from "./courses.service";
import { EXERCISE_COLUMNS, toExercise, type ExerciseRow } from "./exercises.service";

export type LessonsService = ReturnType<typeof createLessonsService>;

export function createLessonsService(db: Db) {
  /** Урок с заданиями. 404 — нет урока или курс не опубликован; 403 — урок закрыт. */
  async function getLesson(userId: string, lessonId: number, locale: Locale): Promise<Lesson> {
    return db.withUserContext(userId, async (client) => {
      const access = await getLessonAccess(client, userId, lessonId);
      if (!access) throw new AppError(404, "NOT_FOUND", MSG.lessonNotFound);
      if (access.status === "locked") {
        throw new AppError(403, "LESSON_LOCKED", MSG.lessonLocked);
      }

      const lesson = await client.query<{
        id: number;
        slug: string;
        title: string;
        position: number;
        xp_reward: number;
        content_md: string;
        translations: unknown;
      }>("select id, slug, title, position, xp_reward, content_md, translations from lessons where id = $1", [lessonId]);
      const row = lesson.rows[0]!;

      // solved — есть верная попытка этого пользователя (RLS и так отдаёт только его submissions).
      const exercises = await client.query<ExerciseRow & { solved: boolean }>(
        `select ${EXERCISE_COLUMNS},
                exists(select 1 from submissions s where s.exercise_id = e.id and s.user_id = $2 and s.status = 'passed') as solved
           from exercises e where e.lesson_id = $1 order by e.position, e.id`,
        [lessonId, userId],
      );

      return {
        id: row.id,
        courseId: access.courseId,
        moduleId: access.moduleId,
        slug: row.slug,
        title: trText(row.translations, locale, "title", row.title),
        position: row.position,
        xpReward: row.xp_reward,
        status: access.status,
        contentMd: trText(row.translations, locale, "contentMd", row.content_md),
        exercises: exercises.rows.map((r) => ({ ...toExercise(r, locale), solved: r.solved })),
      };
    });
  }

  return { getLesson };
}

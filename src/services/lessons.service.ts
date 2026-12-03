import type { Db } from "../plugins/db";
import type { Lesson } from "../types/exercises";
import { AppError } from "../utils/AppError";
import { getLessonAccess } from "./courses.service";
import { EXERCISE_COLUMNS, toExercise, type ExerciseRow } from "./exercises.service";

export type LessonsService = ReturnType<typeof createLessonsService>;

export function createLessonsService(db: Db) {
  /** Урок с заданиями. 404 — нет урока или курс не опубликован; 403 — урок закрыт. */
  async function getLesson(userId: string, lessonId: number): Promise<Lesson> {
    return db.withUserContext(userId, async (client) => {
      const access = await getLessonAccess(client, userId, lessonId);
      if (!access) throw new AppError(404, "NOT_FOUND", "Урок не найден");
      if (access.status === "locked") {
        throw new AppError(403, "LESSON_LOCKED", "Урок пока закрыт: сначала пройдите предыдущий");
      }

      const lesson = await client.query<{
        id: number;
        slug: string;
        title: string;
        position: number;
        xp_reward: number;
        content_md: string;
      }>("select id, slug, title, position, xp_reward, content_md from lessons where id = $1", [lessonId]);
      const row = lesson.rows[0]!;

      const exercises = await client.query<ExerciseRow>(
        `select ${EXERCISE_COLUMNS} from exercises e where e.lesson_id = $1 order by e.position, e.id`,
        [lessonId],
      );

      return {
        id: row.id,
        courseId: access.courseId,
        moduleId: access.moduleId,
        slug: row.slug,
        title: row.title,
        position: row.position,
        xpReward: row.xp_reward,
        status: access.status,
        contentMd: row.content_md,
        exercises: exercises.rows.map(toExercise),
      };
    });
  }

  return { getLesson };
}

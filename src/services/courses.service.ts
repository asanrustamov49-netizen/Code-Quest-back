import type { PoolClient } from "pg";
import { trText } from "../i18n/content";
import type { Locale } from "../i18n/locale";
import type { Db } from "../plugins/db";
import type { CourseDetail, CourseSummary, LessonStatus, ModuleMapItem } from "../types/courses";

export type CoursesService = ReturnType<typeof createCoursesService>;

type CourseRow = {
  id: number;
  slug: string;
  title: string;
  description: string;
  language: string;
  level: string;
  translations: unknown;
};

type LessonRow = {
  id: number;
  slug: string;
  title: string;
  position: number;
  xp_reward: number;
  prerequisite_lesson_id: number | null;
  module_id: number;
  module_slug: string;
  module_title: string;
  module_description: string;
  module_position: number;
  translations: unknown;
  module_translations: unknown;
};

/** Урок в сквозном порядке курса: модули по position, внутри — уроки по position. */
export type OrderedLesson = { id: number; prerequisiteLessonId: number | null };

const COURSE_COLUMNS = "c.id, c.slug, c.title, c.description, c.language, c.level, c.translations";

/**
 * Статусы уроков курса. Урок открыт, если пройден его prerequisite, а без prerequisite —
 * предыдущий урок курса; первый урок открыт всегда. Пройденный урок — `completed` в любом случае.
 */
export function getLessonStatuses(lessons: readonly OrderedLesson[], completed: ReadonlySet<number>): Map<number, LessonStatus> {
  const statuses = new Map<number, LessonStatus>();
  lessons.forEach((lesson, index) => {
    if (completed.has(lesson.id)) {
      statuses.set(lesson.id, "completed");
      return;
    }
    const requiredId = lesson.prerequisiteLessonId ?? (index > 0 ? lessons[index - 1]!.id : null);
    statuses.set(lesson.id, requiredId === null || completed.has(requiredId) ? "current" : "locked");
  });
  return statuses;
}

function percent(done: number, total: number): number {
  return total === 0 ? 0 : Math.round((done / total) * 100);
}

function toSummary(row: CourseRow, lessonsCount: number, completedLessons: number, locale: Locale): CourseSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: trText(row.translations, locale, "title", row.title),
    description: trText(row.translations, locale, "description", row.description),
    language: row.language,
    level: row.level,
    lessonsCount,
    completedLessons,
    progressPercent: percent(completedLessons, lessonsCount),
  };
}

/** id пройденных уроков пользователя (`where user_id` — явно, RLS — второй уровень). */
async function completedLessonIds(client: PoolClient, userId: string): Promise<Set<number>> {
  const { rows } = await client.query<{ lesson_id: number }>(
    "select lesson_id from user_progress where user_id = $1 and status = 'completed'",
    [userId],
  );
  return new Set(rows.map((row) => row.lesson_id));
}

export type LessonAccess = { courseId: number; moduleId: number; status: LessonStatus };

/**
 * Статус урока для пользователя (внутри `withUserContext`). `null` — урока нет или его курс
 * не опубликован. Порядок и правила — те же, что в карте курса (`getLessonStatuses`).
 */
export async function getLessonAccess(client: PoolClient, userId: string, lessonId: number): Promise<LessonAccess | null> {
  const target = await client.query<{ course_id: number; module_id: number }>(
    `select m.course_id, l.module_id
       from lessons l
       join modules m on m.id = l.module_id
       join courses c on c.id = m.course_id
      where l.id = $1 and c.is_published`,
    [lessonId],
  );
  const row = target.rows[0];
  if (!row) return null;

  const lessons = await getCourseLessonStatuses(client, userId, row.course_id);
  return { courseId: row.course_id, moduleId: row.module_id, status: lessons.find((l) => l.id === lessonId)!.status };
}

/** Уроки курса в сквозном порядке со статусами пользователя (внутри `withUserContext`). */
export async function getCourseLessonStatuses(
  client: PoolClient,
  userId: string,
  courseId: number,
): Promise<{ id: number; status: LessonStatus }[]> {
  const { rows: lessons } = await client.query<{ id: number; prerequisite_lesson_id: number | null }>(
    `select l.id, l.prerequisite_lesson_id
       from lessons l
       join modules m on m.id = l.module_id
      where m.course_id = $1
      order by m.position, m.id, l.position, l.id`,
    [courseId],
  );
  const statuses = getLessonStatuses(
    lessons.map((l) => ({ id: l.id, prerequisiteLessonId: l.prerequisite_lesson_id })),
    await completedLessonIds(client, userId),
  );
  return lessons.map((l) => ({ id: l.id, status: statuses.get(l.id)! }));
}

/** Процент пройденных уроков: целое 0–100, курс без уроков → 0. */
export function progressPercent(done: number, total: number): number {
  return percent(done, total);
}

export function createCoursesService(db: Db) {
  async function listCourses(userId: string, locale: Locale): Promise<CourseSummary[]> {
    return db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<CourseRow & { lesson_ids: number[] }>(
        `select ${COURSE_COLUMNS},
                coalesce(array_agg(l.id) filter (where l.id is not null), '{}') as lesson_ids
           from courses c
           left join modules m on m.course_id = c.id
           left join lessons l on l.module_id = m.id
          where c.is_published
          group by c.id
          order by c.id`,
      );
      const completed = await completedLessonIds(client, userId);
      return rows.map((row) =>
        toSummary(row, row.lesson_ids.length, row.lesson_ids.filter((id) => completed.has(id)).length, locale),
      );
    });
  }

  /** Курс с картой уроков или `null`, если курса нет или он не опубликован. */
  async function getCourse(userId: string, courseId: number, locale: Locale): Promise<CourseDetail | null> {
    return db.withUserContext(userId, async (client) => {
      const course = await client.query<CourseRow>(`select ${COURSE_COLUMNS} from courses c where c.id = $1 and c.is_published`, [
        courseId,
      ]);
      const row = course.rows[0];
      if (!row) return null;

      // Модули без уроков тоже попадают в карту (left join).
      const { rows: lessonRows } = await client.query<LessonRow & { id: number | null }>(
        `select l.id, l.slug, l.title, l.position, l.xp_reward, l.prerequisite_lesson_id, l.translations,
                m.id as module_id, m.slug as module_slug, m.title as module_title,
                m.description as module_description, m.position as module_position,
                m.translations as module_translations
           from modules m
           left join lessons l on l.module_id = m.id
          where m.course_id = $1
          order by m.position, m.id, l.position, l.id`,
        [courseId],
      );
      const completed = await completedLessonIds(client, userId);

      const lessons = lessonRows.filter((r): r is LessonRow => r.id !== null);
      const statuses = getLessonStatuses(
        lessons.map((l) => ({ id: l.id, prerequisiteLessonId: l.prerequisite_lesson_id })),
        completed,
      );

      const modules: ModuleMapItem[] = [];
      for (const r of lessonRows) {
        let current = modules.at(-1);
        if (current?.id !== r.module_id) {
          current = {
            id: r.module_id,
            slug: r.module_slug,
            title: trText(r.module_translations, locale, "title", r.module_title),
            description: trText(r.module_translations, locale, "description", r.module_description),
            position: r.module_position,
            lessons: [],
          };
          modules.push(current);
        }
        if (r.id === null) continue;
        current.lessons.push({
          id: r.id,
          slug: r.slug,
          title: trText(r.translations, locale, "title", r.title),
          position: r.position,
          xpReward: r.xp_reward,
          status: statuses.get(r.id)!,
        });
      }

      const completedCount = lessons.filter((l) => completed.has(l.id)).length;
      return { ...toSummary(row, lessons.length, completedCount, locale), modules };
    });
  }

  return { listCourses, getCourse };
}

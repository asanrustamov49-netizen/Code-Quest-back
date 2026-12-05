import type { PoolClient } from "pg";
import { trText } from "../i18n/content";
import type { Locale } from "../i18n/locale";
import { MSG } from "../i18n/messages";
import type { Db } from "../plugins/db";
import type { AdminCourse, AdminOverview, AdminUser } from "../types/admin";
import type { UserRole } from "../types/auth";
import { AppError } from "../utils/AppError";

export type AdminService = ReturnType<typeof createAdminService>;

/** Код PostgreSQL `insufficient_privilege`: его бросают admin_*-функции миграции 012. */
const INSUFFICIENT_PRIVILEGE = "42501";

function forbidden(): AppError {
  return new AppError(403, "FORBIDDEN", MSG.forbidden);
}

/**
 * Админка (MVP). Два уровня проверки роли: `assertAdmin` в начале каждой транзакции
 * и сами SECURITY DEFINER-функции (миграция 012), которые без роли admin бросают 42501.
 * Чужие строки users/user_stats читаются только через эти функции — RLS у codequest_app не снимается.
 */
export function createAdminService(db: Db) {
  async function assertAdmin(client: PoolClient): Promise<void> {
    const { rows } = await client.query<{ ok: boolean }>("select is_app_admin() as ok");
    if (!rows[0]?.ok) throw forbidden();
  }

  /** Выполняет fn под пользователем, только если он администратор; 42501 из функций БД → 403. */
  async function asAdmin<T>(userId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
    try {
      return await db.withUserContext(userId, async (client) => {
        await assertAdmin(client);
        return fn(client);
      });
    } catch (error) {
      if ((error as { code?: unknown }).code === INSUFFICIENT_PRIVILEGE) throw forbidden();
      throw error;
    }
  }

  async function getOverview(userId: string): Promise<AdminOverview> {
    return asAdmin(userId, async (client) => {
      const { rows } = await client.query<Record<string, string>>("select * from admin_overview()");
      const n = (key: string) => Number(rows[0]?.[key] ?? 0);
      return {
        users: { total: n("users_total"), admins: n("admins_total"), newLast7Days: n("users_new_7d"), activeToday: n("active_today") },
        courses: { total: n("courses_total"), published: n("courses_published"), drafts: n("courses_total") - n("courses_published") },
        lessons: n("lessons_total"),
        submissions: n("submissions_total"),
      };
    });
  }

  async function listUsers(userId: string, limit: number, offset: number): Promise<{ users: AdminUser[]; total: number }> {
    return asAdmin(userId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        email: string;
        name: string;
        role: UserRole;
        created_at: Date;
        xp: number;
        level: number;
        last_active_date: string | null;
        total: string;
      }>(
        `select id, email, name, role, created_at, xp, level,
                to_char(last_active_date, 'YYYY-MM-DD') as last_active_date, total
           from admin_list_users($1, $2)`,
        [limit, offset],
      );
      let total = Number(rows[0]?.total ?? 0);
      if (rows.length === 0 && offset > 0) {
        // Страница за концом списка: окно пустое, общее число берём из сводки.
        const count = await client.query<{ users_total: string }>("select users_total from admin_overview()");
        total = Number(count.rows[0]?.users_total ?? 0);
      }
      return {
        total,
        users: rows.map((row) => ({
          id: row.id,
          email: row.email,
          name: row.name,
          role: row.role,
          createdAt: row.created_at.toISOString(),
          xp: row.xp,
          level: row.level,
          lastActiveDate: row.last_active_date,
        })),
      };
    });
  }

  /** Все курсы, включая черновики (политика content_read их пропускает; студентам их отсекает courses.service). */
  async function listCourses(userId: string, locale: Locale): Promise<AdminCourse[]> {
    return asAdmin(userId, async (client) => {
      const { rows } = await client.query<{
        id: number;
        slug: string;
        title: string;
        level: string;
        is_published: boolean;
        translations: unknown;
        modules: string;
        lessons: string;
      }>(
        `select c.id, c.slug, c.title, c.level, c.is_published, c.translations,
                (select count(*) from modules m where m.course_id = c.id) as modules,
                (select count(*) from lessons l join modules m on m.id = l.module_id where m.course_id = c.id) as lessons
           from courses c
          order by c.id`,
      );
      return rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        title: trText(row.translations, locale, "title", row.title),
        level: row.level,
        status: row.is_published ? "published" : "draft",
        modules: Number(row.modules),
        lessons: Number(row.lessons),
      }));
    });
  }

  /** Публикует курс или снимает с публикации (черновик студентам не виден). */
  async function setCoursePublished(userId: string, courseId: number, published: boolean, locale: Locale): Promise<AdminCourse> {
    await asAdmin(userId, async (client) => {
      const { rows } = await client.query<{ found: boolean }>("select admin_set_course_published($1, $2) as found", [
        courseId,
        published,
      ]);
      if (!rows[0]?.found) throw new AppError(404, "NOT_FOUND", MSG.courseNotFound);
    });
    const course = (await listCourses(userId, locale)).find((item) => item.id === courseId);
    if (!course) throw new AppError(404, "NOT_FOUND", MSG.courseNotFound);
    return course;
  }

  return { getOverview, listUsers, listCourses, setCoursePublished };
}

import type { PoolClient } from "pg";
import { trText } from "../i18n/content";
import type { Locale } from "../i18n/locale";
import type { Db } from "../plugins/db";
import type { AchievementInfo, AchievementItem } from "../types/gamification";

export type AchievementsService = ReturnType<typeof createAchievementsService>;

type AchievementRow = AchievementInfo & { id: number; criteria: unknown; translations: unknown };

/** Название и описание достижения на языке запроса. */
function toInfo(row: AchievementInfo & { translations: unknown }, locale: Locale): AchievementInfo {
  return {
    code: row.code,
    title: trText(row.translations, locale, "title", row.title),
    description: trText(row.translations, locale, "description", row.description),
    icon: row.icon,
  };
}

/** Счётчики по `criteria.type` (seeds/achievements.ts). Неизвестный тип → 0 (не выдаётся). */
const COUNTERS: Record<string, (client: PoolClient, userId: string) => Promise<number>> = {
  lessons_completed: (client, userId) =>
    count(client, "select count(*)::int as n from user_progress where user_id = $1 and status = 'completed'", [userId]),
  // Первые верные решения — строки xp_events с reason = 'exercise'. fix_bug не считается.
  code_exercises_solved: (client, userId) =>
    count(
      client,
      `select count(*)::int as n from xp_events x join exercises e on e.id = x.exercise_id
        where x.user_id = $1 and x.reason = 'exercise' and e.type = 'code'`,
      [userId],
    ),
  solved_without_hints: (client, userId) =>
    count(client, "select count(*)::int as n from xp_events where user_id = $1 and reason = 'exercise' and without_hint", [userId]),
  modules_completed: (client, userId) =>
    count(
      client,
      `select count(*)::int as n
         from modules m
        where exists (select 1 from lessons l where l.module_id = m.id)
          and not exists (
            select 1 from lessons l
             where l.module_id = m.id
               and not exists (
                 select 1 from user_progress p
                  where p.user_id = $1 and p.lesson_id = l.id and p.status = 'completed'
               )
          )`,
      [userId],
    ),
  projects_completed: (client, userId) =>
    count(client, "select count(*)::int as n from user_projects where user_id = $1 and status = 'completed'", [userId]),
};

async function count(client: PoolClient, sql: string, params: unknown[]): Promise<number> {
  const { rows } = await client.query<{ n: number }>(sql, params);
  return rows[0]?.n ?? 0;
}

function parseCriteria(criteria: unknown): { type: string; count: number } | null {
  if (typeof criteria !== "object" || criteria === null) return null;
  const { type, count: needed } = criteria as Record<string, unknown>;
  if (typeof type !== "string" || typeof needed !== "number") return null;
  return { type, count: needed };
}

/**
 * Выдаёт достижения, условия которых теперь выполнены. Вызывается в транзакции начисления
 * после обновления user_stats (строка заблокирована — параллельной выдачи нет; PK — страховка).
 */
export async function grantAchievements(
  client: PoolClient,
  userId: string,
  now: Date,
  streakCurrent: number,
  locale: Locale,
): Promise<AchievementInfo[]> {
  const { rows } = await client.query<AchievementRow>(
    `select a.id, a.code, a.title, a.description, a.icon, a.criteria, a.translations
       from achievements a
      where not exists (select 1 from user_achievements ua where ua.user_id = $1 and ua.achievement_id = a.id)
      order by a.id`,
    [userId],
  );

  const cache = new Map<string, number>();
  const progressOf = async (type: string): Promise<number> => {
    if (type === "streak_days") return streakCurrent;
    const counter = COUNTERS[type];
    if (!counter) return 0;
    if (!cache.has(type)) cache.set(type, await counter(client, userId));
    return cache.get(type)!;
  };

  const earned: AchievementInfo[] = [];
  for (const row of rows) {
    const criteria = parseCriteria(row.criteria);
    if (!criteria || (await progressOf(criteria.type)) < criteria.count) continue;
    await client.query(
      "insert into user_achievements (user_id, achievement_id, earned_at) values ($1, $2, $3) on conflict do nothing",
      [userId, row.id, now],
    );
    earned.push(toInfo(row, locale));
  }
  return earned;
}

export function createAchievementsService(db: Db) {
  async function listAchievements(userId: string, locale: Locale): Promise<AchievementItem[]> {
    return db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<AchievementInfo & { earned_at: Date | null; translations: unknown }>(
        `select a.code, a.title, a.description, a.icon, a.translations, ua.earned_at
           from achievements a
           left join user_achievements ua on ua.achievement_id = a.id and ua.user_id = $1
          order by a.id`,
        [userId],
      );
      return rows.map((r) => ({
        ...toInfo(r, locale),
        earned: r.earned_at !== null,
        earnedAt: r.earned_at === null ? null : r.earned_at.toISOString(),
      }));
    });
  }

  return { listAchievements };
}

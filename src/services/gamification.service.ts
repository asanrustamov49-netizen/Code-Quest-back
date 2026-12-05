import type { PoolClient } from "pg";
import type { Db } from "../plugins/db";
import type { Reward, Stats } from "../types/gamification";
import type { Locale } from "../i18n/locale";
import { grantAchievements } from "./achievements.service";

export type GamificationService = ReturnType<typeof createGamificationService>;

/** Источник текущего времени (в тестах подменяется через `ApiConfig.now`). */
export type Clock = () => Date;

// ---------- Формулы (docs/API.md, «Геймификация») ----------

/** `floor(sqrt(xp / 50)) + 1`: уровень 2 — с 50 XP, 3 — с 200, 4 — с 450. */
export function levelForXp(xp: number): number {
  return Math.floor(Math.sqrt(xp / 50)) + 1;
}

/** Сколько XP осталось до следующего уровня: `50 · level² − xp`. */
export function xpToNextLevel(xp: number): number {
  return 50 * levelForXp(xp) ** 2 - xp;
}

/** XP за первое верное решение задания: без подсказки ×1,5 с округлением вверх. */
export function exerciseXp(xpReward: number, withoutHint: boolean): number {
  return withoutHint ? Math.ceil(xpReward * 1.5) : xpReward;
}

/** Дата `YYYY-MM-DD` в часовом поясе пользователя (IANA, проверен при сохранении профиля). */
export function localDate(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function previousDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

type StreakState = { current: number; best: number; lastActiveDate: string | null };

/**
 * Серия после активного дня `today`: тот же день → без изменений; вчера → +1; иначе → 1.
 * Последний активный день «позже» сегодняшнего бывает после смены часового пояса на западный —
 * считается тем же днём. Даты `YYYY-MM-DD` сравниваются как строки.
 */
export function nextStreak(state: StreakState, today: string): { current: number; best: number } {
  let current: number;
  if (state.lastActiveDate !== null && state.lastActiveDate >= today) current = Math.max(state.current, 1);
  else if (state.lastActiveDate === previousDay(today)) current = state.current + 1;
  else current = 1;
  return { current, best: Math.max(state.best, current) };
}

/** Текущая серия для показа: хранимая, если последний активный день не раньше вчера; иначе 0. */
export function effectiveStreak(current: number, lastActiveDate: string | null, today: string): number {
  return lastActiveDate !== null && lastActiveDate >= previousDay(today) ? current : 0;
}

// ---------- Начисление (в транзакции submit / lesson-complete) ----------

export type RewardInput = {
  /** Верно решённое задание: XP — только если это первое верное решение. */
  exercise?: { id: number; xpReward: number };
  /** Завершённый урок: XP — только при первом завершении. */
  lesson?: { id: number; xpReward: number };
  /** Впервые сданный проект (B9): XP — только при первом завершении, без бонусов. */
  project?: { id: number; xpReward: number };
  /** Засчитать день в серию, даже если XP не начислен (верная попытка, в том числе повторная). */
  activity: boolean;
  /** Язык названий и описаний новых достижений в ответе. */
  locale: Locale;
};

const NO_REWARD: Reward = { xpAwarded: 0, levelUp: false, newAchievements: [] };

/**
 * Начисляет XP, обновляет уровень и серию, выдаёт достижения. Вызывается внутри
 * `db.withUserContext` после записи попытки / прогресса. Строка user_stats блокируется
 * (`FOR UPDATE`) первой — начисления одного пользователя идут строго по очереди, поэтому
 * «первое решение» = «в xp_events ещё нет строки» (уникальные индексы — страховка).
 */
export async function applyReward(client: PoolClient, userId: string, now: Date, input: RewardInput): Promise<Reward> {
  const { rows } = await client.query<{
    xp: number;
    streak_current: number;
    streak_best: number;
    last_active_date: string | null;
    timezone: string;
  }>(
    `select s.xp, s.streak_current, s.streak_best, to_char(s.last_active_date, 'YYYY-MM-DD') as last_active_date, p.timezone
       from user_stats s
       join user_profiles p on p.user_id = s.user_id
      where s.user_id = $1
      for update of s`,
    [userId],
  );
  const stats = rows[0];
  if (!stats) throw new Error("Нет строки user_stats у пользователя");
  const today = localDate(now, stats.timezone);

  let xpAwarded = 0;
  let awarded = false;

  if (input.exercise) {
    const hint = await client.query("select 1 from hint_usage where user_id = $1 and exercise_id = $2 limit 1", [userId, input.exercise.id]);
    const withoutHint = hint.rowCount === 0;
    const amount = exerciseXp(input.exercise.xpReward, withoutHint);
    const inserted = await client.query(
      `insert into xp_events (user_id, amount, reason, exercise_id, without_hint, day, created_at)
       values ($1, $2, 'exercise', $3, $4, $5::date, $6)
       on conflict (user_id, exercise_id) where reason = 'exercise' do nothing`,
      [userId, amount, input.exercise.id, withoutHint, today, now],
    );
    if (inserted.rowCount) {
      xpAwarded += amount;
      awarded = true;
    }
  }

  if (input.lesson) {
    const inserted = await client.query(
      `insert into xp_events (user_id, amount, reason, lesson_id, day, created_at)
       values ($1, $2, 'lesson', $3, $4::date, $5)
       on conflict (user_id, lesson_id) where reason = 'lesson' do nothing`,
      [userId, input.lesson.xpReward, input.lesson.id, today, now],
    );
    if (inserted.rowCount) {
      xpAwarded += input.lesson.xpReward;
      awarded = true;
    }
  }

  if (input.project) {
    const inserted = await client.query(
      `insert into xp_events (user_id, amount, reason, project_id, day, created_at)
       values ($1, $2, 'project', $3, $4::date, $5)
       on conflict (user_id, project_id) where reason = 'project' do nothing`,
      [userId, input.project.xpReward, input.project.id, today, now],
    );
    if (inserted.rowCount) {
      xpAwarded += input.project.xpReward;
      awarded = true;
    }
  }

  if (!input.activity && !awarded) return NO_REWARD;

  const xp = stats.xp + xpAwarded;
  const level = levelForXp(xp);
  const streak = nextStreak({ current: stats.streak_current, best: stats.streak_best, lastActiveDate: stats.last_active_date }, today);
  // Последний активный день назад не сдвигается (см. nextStreak).
  const lastActiveDate = stats.last_active_date !== null && stats.last_active_date > today ? stats.last_active_date : today;
  await client.query(
    `update user_stats
        set xp = $2, level = $3, streak_current = $4, streak_best = $5, last_active_date = $6::date, updated_at = $7
      where user_id = $1`,
    [userId, xp, level, streak.current, streak.best, lastActiveDate, now],
  );

  return {
    xpAwarded,
    levelUp: level > levelForXp(stats.xp),
    newAchievements: await grantAchievements(client, userId, now, streak.current, input.locale),
  };
}

// ---------- GET /stats ----------

export function createGamificationService(db: Db, clock: Clock) {
  async function getStats(userId: string): Promise<Stats> {
    return db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<{
        xp: number;
        streak_current: number;
        streak_best: number;
        last_active_date: string | null;
        timezone: string;
        daily_goal_xp: number;
      }>(
        `select s.xp, s.streak_current, s.streak_best, to_char(s.last_active_date, 'YYYY-MM-DD') as last_active_date,
                p.timezone, p.daily_goal_xp
           from user_stats s
           join user_profiles p on p.user_id = s.user_id
          where s.user_id = $1`,
        [userId],
      );
      const row = rows[0];
      if (!row) throw new Error("Нет строки user_stats у пользователя");
      const today = localDate(clock(), row.timezone);

      const todayXp = await client.query<{ sum: number }>(
        "select coalesce(sum(amount), 0)::int as sum from xp_events where user_id = $1 and day = $2::date",
        [userId, today],
      );

      return {
        xp: row.xp,
        level: levelForXp(row.xp),
        xpToNextLevel: xpToNextLevel(row.xp),
        streakCurrent: effectiveStreak(row.streak_current, row.last_active_date, today),
        streakBest: row.streak_best,
        todayXp: todayXp.rows[0]?.sum ?? 0,
        dailyGoalXp: row.daily_goal_xp,
      };
    });
  }

  return { getStats };
}

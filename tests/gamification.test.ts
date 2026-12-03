import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "../src/plugins/logger";
import {
  effectiveStreak,
  exerciseXp,
  levelForXp,
  localDate,
  nextStreak,
  xpToNextLevel,
} from "../src/services/gamification.service";
import { achievements as achievementCatalog } from "../seeds/achievements";
import { startTestApi, type TestApi } from "./helpers/testApi";

/**
 * B7: XP, уровни, серия (streak), достижения, GET /stats, GET /achievements.
 * Время API подменяется (`ApiConfig.now`), часовой пояс пользователя — Asia/Bishkek (UTC+6).
 *
 * Курс (опубликован):
 *   модуль 1: L1 (choice 5 XP + fill_blank 10 XP, урок 10 XP), L2 (теория, урок 20 XP)
 *   модуль 2: L3 (fix_bug 10 XP + code 10 XP, урок 10 XP), L4 (choice 5 XP, урок 10 XP)
 */

describe("формулы (чистые функции)", () => {
  it("уровень: floor(sqrt(xp / 50)) + 1 и XP до следующего уровня", () => {
    expect([0, 49, 50, 199, 200, 449, 450].map(levelForXp)).toEqual([1, 1, 2, 2, 3, 3, 4]);
    expect(xpToNextLevel(0)).toBe(50);
    expect(xpToNextLevel(215)).toBe(235);
    expect(xpToNextLevel(450)).toBe(350);
  });

  it("XP задания: без подсказки ×1,5 с округлением вверх", () => {
    expect(exerciseXp(5, true)).toBe(8);
    expect(exerciseXp(10, true)).toBe(15);
    expect(exerciseXp(5, false)).toBe(5);
    expect(exerciseXp(0, true)).toBe(0);
  });

  it("дата в часовом поясе пользователя", () => {
    expect(localDate(new Date("2026-12-03T17:59:00Z"), "Asia/Bishkek")).toBe("2026-12-03");
    expect(localDate(new Date("2026-12-03T18:00:00Z"), "Asia/Bishkek")).toBe("2026-12-04");
    expect(localDate(new Date("2026-12-03T02:00:00Z"), "America/New_York")).toBe("2026-12-02");
  });

  it("серия: тот же день → без изменений, вчера → +1, пропуск или первый раз → 1", () => {
    const stats = (current: number, best: number, last: string | null) => ({ current, best, lastActiveDate: last });
    expect(nextStreak(stats(0, 0, null), "2026-12-03")).toEqual({ current: 1, best: 1 });
    expect(nextStreak(stats(2, 2, "2026-12-03"), "2026-12-03")).toEqual({ current: 2, best: 2 });
    expect(nextStreak(stats(2, 2, "2026-12-02"), "2026-12-03")).toEqual({ current: 3, best: 3 });
    expect(nextStreak(stats(4, 7, "2026-12-01"), "2026-12-03")).toEqual({ current: 1, best: 7 });
    // через границу месяца и года
    expect(nextStreak(stats(1, 1, "2026-11-30"), "2026-12-01")).toEqual({ current: 2, best: 2 });
    expect(nextStreak(stats(1, 1, "2026-12-31"), "2027-01-01")).toEqual({ current: 2, best: 2 });
    // часовой пояс сменили на западный: последний активный день «позже» сегодняшнего — как тот же день
    expect(nextStreak(stats(3, 3, "2026-12-04"), "2026-12-03")).toEqual({ current: 3, best: 3 });
  });

  it("текущая серия для показа: прервана, если последний активный день раньше вчера", () => {
    expect(effectiveStreak(3, "2026-12-03", "2026-12-03")).toBe(3);
    expect(effectiveStreak(3, "2026-12-02", "2026-12-03")).toBe(3);
    expect(effectiveStreak(3, "2026-12-01", "2026-12-03")).toBe(0);
    expect(effectiveStreak(0, null, "2026-12-03")).toBe(0);
    expect(effectiveStreak(3, "2026-12-04", "2026-12-03")).toBe(3);
  });
});

let api: TestApi;
let now = new Date("2026-12-03T06:00:00Z");

const ids = { l1: 0, l2: 0, l3: 0, l4: 0, choice1: 0, fill1: 0, fix3: 0, code3: 0, choice4: 0 };

async function insertId(sql: string, params: unknown[]): Promise<number> {
  const { rows } = await api.db.query<{ id: number }>(`${sql} returning id`, params);
  return rows[0]!.id;
}

beforeAll(async () => {
  api = await startTestApi({ now: () => now });

  for (const a of achievementCatalog) {
    await api.db.query("insert into achievements (code, title, description, icon, criteria) values ($1, $2, $3, $4, $5::jsonb)", [
      a.code,
      a.title,
      a.description,
      a.icon,
      JSON.stringify(a.criteria),
    ]);
  }

  const courseId = await insertId(
    "insert into courses (slug, title, description, language, level, is_published) values ('gm', 'gm', 'd', 'javascript', 'beginner', true)",
    [],
  );
  const mod = (slug: string, position: number) =>
    insertId("insert into modules (course_id, slug, title, position) values ($1, $2, $2, $3)", [courseId, slug, position]);
  const lesson = (moduleId: number, slug: string, position: number, xp: number) =>
    insertId("insert into lessons (module_id, slug, title, content_md, position, xp_reward) values ($1, $2, $2, 'т', $3, $4)", [
      moduleId,
      slug,
      position,
      xp,
    ]);
  const exercise = (lessonId: number, slug: string, type: string, position: number, xp: number, answer: unknown, tests?: unknown) =>
    insertId(
      `insert into exercises (lesson_id, slug, type, prompt, options, answer, tests, xp_reward, position)
       values ($1, $2, $3, 'p', $4::jsonb, $5::jsonb, $6::jsonb, $7, $8)`,
      [
        lessonId,
        slug,
        type,
        type === "choice" ? JSON.stringify({ choices: ["a", "b"] }) : null,
        JSON.stringify(answer),
        tests === undefined ? null : JSON.stringify(tests),
        xp,
        position,
      ],
    );

  const m1 = await mod("gm-m1", 1);
  const m2 = await mod("gm-m2", 2);
  ids.l1 = await lesson(m1, "gm-l1", 1, 10);
  ids.l2 = await lesson(m1, "gm-l2", 2, 20);
  ids.l3 = await lesson(m2, "gm-l3", 1, 10);
  ids.l4 = await lesson(m2, "gm-l4", 2, 10);
  ids.choice1 = await exercise(ids.l1, "gm-l1-choice", "choice", 1, 5, { index: 1 });
  ids.fill1 = await exercise(ids.l1, "gm-l1-fill", "fill_blank", 2, 10, { values: ["let"] });
  const xTest = [{ name: "x = 1", call: "x", expected: 1 }];
  ids.fix3 = await exercise(ids.l3, "gm-l3-fix", "fix_bug", 1, 10, { solution: "const x = 1;" }, xTest);
  ids.code3 = await exercise(ids.l3, "gm-l3-code", "code", 2, 10, { solution: "const x = 1;" }, xTest);
  ids.choice4 = await exercise(ids.l4, "gm-l4-choice", "choice", 1, 5, { index: 0 });
});

beforeEach(async () => {
  await api.clearUsers();
  now = new Date("2026-12-03T06:00:00Z"); // 12:00 в Бишкеке
});

afterAll(async () => {
  await api?.stop();
});

let userCounter = 0;

async function newUser(): Promise<{ id: string; token: string }> {
  userCounter += 1;
  const res = await request(api.app)
    .post("/auth/register")
    .send({ email: `gm${userCounter}@codequest.dev`, password: "gamification-1", name: "Ученик" });
  expect(res.status).toBe(201);
  return { id: res.body.data.user.id as string, token: res.body.data.token as string };
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

function submit(token: string, exerciseId: number, answer: unknown) {
  return request(api.app).post(`/exercises/${exerciseId}/submit`).set(auth(token)).send({ answer });
}

function completeLesson(token: string, lessonId: number) {
  return request(api.app).post("/progress/lesson-complete").set(auth(token)).send({ lessonId });
}

async function getStats(token: string) {
  const res = await request(api.app).get("/stats").set(auth(token));
  expect(res.status).toBe(200);
  return res.body.data;
}

async function statsRow(userId: string) {
  const { rows } = await api.db.query(
    "select xp, level, streak_current, streak_best, to_char(last_active_date, 'YYYY-MM-DD') as last_active_date from user_stats where user_id = $1",
    [userId],
  );
  return rows[0];
}

const solveChoice = (token: string) => submit(token, ids.choice1, { index: 1 });
const solveFill = (token: string) => submit(token, ids.fill1, { values: ["let"] });
const codes = (list: { code: string }[]) => list.map((a) => a.code);

describe("XP за задания и уроки", () => {
  it("первое верное решение: xpReward ×1,5 без подсказки; повтор → 0, XP не растёт (Review Focus #2)", async () => {
    const user = await newUser();

    const first = await solveChoice(user.token);
    expect(first.body.data).toMatchObject({ status: "passed", xpAwarded: 8, levelUp: false });
    expect((await statsRow(user.id))?.xp).toBe(8);

    const again = await solveChoice(user.token);
    expect(again.body.data).toMatchObject({ status: "passed", xpAwarded: 0, levelUp: false, newAchievements: [] });
    expect((await statsRow(user.id))?.xp).toBe(8);

    const { rows } = await api.db.query("select reason, amount, without_hint from xp_events where user_id = $1", [user.id]);
    expect(rows).toEqual([{ reason: "exercise", amount: 8, without_hint: true }]);
  });

  it("неверная попытка XP не даёт; верная после неё — первое решение с бонусом", async () => {
    const user = await newUser();

    const wrong = await submit(user.token, ids.choice1, { index: 0 });
    expect(wrong.body.data).toMatchObject({ status: "failed", xpAwarded: 0, levelUp: false, newAchievements: [] });
    expect((await statsRow(user.id))?.xp).toBe(0);

    expect((await solveChoice(user.token)).body.data.xpAwarded).toBe(8);
  });

  it("с подсказкой по заданию (до решения) — XP без бонуса, решение не считается «без подсказок»", async () => {
    const user = await newUser();
    await api.db.query("insert into hint_usage (user_id, exercise_id) values ($1, $2)", [user.id, ids.choice1]);

    expect((await solveChoice(user.token)).body.data.xpAwarded).toBe(5);
    const { rows } = await api.db.query("select without_hint from xp_events where user_id = $1", [user.id]);
    expect(rows).toEqual([{ without_hint: false }]);
  });

  it("попытка, завершившая урок: XP задания + XP урока, достижение first_lesson", async () => {
    const user = await newUser();
    await solveChoice(user.token);

    const last = await solveFill(user.token);
    expect(last.body.data).toMatchObject({ lessonCompleted: true, xpAwarded: 15 + 10, levelUp: false });
    expect(codes(last.body.data.newAchievements)).toEqual(["first_lesson"]);
    expect(last.body.data.newAchievements[0]).toEqual({
      code: "first_lesson",
      title: "Первый шаг",
      description: "Завершите первый урок.",
      icon: "🚀",
    });
    expect((await statsRow(user.id))?.xp).toBe(8 + 15 + 10);
  });

  it("lesson-complete: XP урока один раз, повышение уровня, module_done; повторный вызов → 0", async () => {
    const user = await newUser();
    await solveChoice(user.token);
    await solveFill(user.token); // 33 XP

    const res = await completeLesson(user.token, ids.l2);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ lessonId: ids.l2, status: "completed", nextLessonId: ids.l3, xpAwarded: 20, levelUp: true });
    expect(codes(res.body.data.newAchievements)).toEqual(["module_done"]);
    expect(await statsRow(user.id)).toMatchObject({ xp: 53, level: 2 });

    const again = await completeLesson(user.token, ids.l2);
    expect(again.body.data).toMatchObject({ xpAwarded: 0, levelUp: false, newAchievements: [] });
    expect(await statsRow(user.id)).toMatchObject({ xp: 53, level: 2 });
  });

  it("first_code выдаётся ровно один раз и только за задание code (не fix_bug)", async () => {
    const user = await newUser();
    await solveChoice(user.token);
    await solveFill(user.token);
    await completeLesson(user.token, ids.l2);

    const fix = await submit(user.token, ids.fix3, { code: "const x = 1;" });
    expect(fix.body.data.status).toBe("passed");
    expect(codes(fix.body.data.newAchievements)).not.toContain("first_code");

    const code = await submit(user.token, ids.code3, { code: "const x = 1;" });
    expect(code.body.data).toMatchObject({ status: "passed", lessonCompleted: true, xpAwarded: 15 + 10 });
    expect(codes(code.body.data.newAchievements)).toContain("first_code");

    const again = await submit(user.token, ids.code3, { code: "const x = 1;" });
    expect(again.body.data).toMatchObject({ xpAwarded: 0, newAchievements: [] });

    const { rows } = await api.db.query(
      "select count(*)::int as n from user_achievements ua join achievements a on a.id = ua.achievement_id where ua.user_id = $1 and a.code = 'first_code'",
      [user.id],
    );
    expect(rows[0]?.n).toBe(1);
  });

  it("две одновременные верные попытки одного задания — XP начисляется один раз", async () => {
    const user = await newUser();

    const results = await Promise.all([solveChoice(user.token), solveChoice(user.token)]);
    expect(results.map((r) => r.body.data.xpAwarded).sort()).toEqual([0, 8]);
    expect((await statsRow(user.id))?.xp).toBe(8);
  });

  it("XP одного пользователя не влияет на другого", async () => {
    const a = await newUser();
    const b = await newUser();
    await solveChoice(a.token);

    expect((await solveChoice(b.token)).body.data.xpAwarded).toBe(8);
    expect((await getStats(b.token)).xp).toBe(8);
  });
});

describe("серия занятий (Review Focus #5)", () => {
  it("два занятия в один день → +0; граница суток по времени пользователя → +1; пропуск дня → 1", async () => {
    const user = await newUser();

    now = new Date("2026-12-03T06:00:00Z"); // 3 декабря, 12:00 Бишкек
    await submit(user.token, ids.choice1, { index: 1 });
    expect(await statsRow(user.id)).toMatchObject({ streak_current: 1, streak_best: 1, last_active_date: "2026-12-03" });

    now = new Date("2026-12-03T17:30:00Z"); // 3 декабря, 23:30 Бишкек — тот же день
    await submit(user.token, ids.choice1, { index: 1 }); // повторное верное решение тоже занятие
    expect(await statsRow(user.id)).toMatchObject({ streak_current: 1, last_active_date: "2026-12-03" });

    now = new Date("2026-12-03T18:30:00Z"); // по UTC ещё 3-е, в Бишкеке уже 4 декабря 00:30
    await submit(user.token, ids.choice1, { index: 1 });
    expect(await statsRow(user.id)).toMatchObject({ streak_current: 2, streak_best: 2, last_active_date: "2026-12-04" });

    now = new Date("2026-12-06T06:00:00Z"); // 5-е пропущено
    expect((await getStats(user.token)).streakCurrent).toBe(0); // серия уже прервана — показываем 0
    await submit(user.token, ids.choice1, { index: 1 });
    expect(await statsRow(user.id)).toMatchObject({ streak_current: 1, streak_best: 2, last_active_date: "2026-12-06" });
  });

  it("неверная попытка день не засчитывает", async () => {
    const user = await newUser();
    await solveChoice(user.token);

    now = new Date("2026-12-04T06:00:00Z");
    await submit(user.token, ids.fill1, { values: ["var"] });
    expect(await statsRow(user.id)).toMatchObject({ streak_current: 1, last_active_date: "2026-12-03" });
  });

  it("три дня подряд → достижение streak_3", async () => {
    const user = await newUser();
    for (const [i, day] of ["2026-12-03", "2026-12-04", "2026-12-05"].entries()) {
      now = new Date(`${day}T06:00:00Z`);
      const res = await solveChoice(user.token);
      expect(codes(res.body.data.newAchievements).includes("streak_3")).toBe(i === 2);
    }
    expect(await statsRow(user.id)).toMatchObject({ streak_current: 3, streak_best: 3 });
  });

  it("смена часового пояса на западный не сбрасывает серию и не сдвигает последний день назад", async () => {
    const user = await newUser();
    now = new Date("2026-12-03T06:00:00Z");
    await solveChoice(user.token);
    now = new Date("2026-12-03T18:30:00Z"); // 4 декабря, 00:30 Бишкек
    await solveChoice(user.token);
    expect(await statsRow(user.id)).toMatchObject({ streak_current: 2, last_active_date: "2026-12-04" });

    await request(api.app).patch("/auth/me").set(auth(user.token)).send({ timezone: "America/New_York" }); // там 3 декабря
    expect((await getStats(user.token)).streakCurrent).toBe(2);
    await solveChoice(user.token);
    expect(await statsRow(user.id)).toMatchObject({ streak_current: 2, streak_best: 2, last_active_date: "2026-12-04" });
  });

  it("часовой пояс берётся из профиля", async () => {
    const user = await newUser();
    await request(api.app).patch("/auth/me").set(auth(user.token)).send({ timezone: "America/New_York" });

    now = new Date("2026-12-03T02:00:00Z"); // в Нью-Йорке ещё 2 декабря
    await solveChoice(user.token);
    expect((await statsRow(user.id))?.last_active_date).toBe("2026-12-02");
  });
});

describe("GET /stats", () => {
  it("XP, уровень, до следующего уровня, серия, XP за сегодня и дневная цель", async () => {
    const user = await newUser();
    expect(await getStats(user.token)).toEqual({
      xp: 0,
      level: 1,
      xpToNextLevel: 50,
      streakCurrent: 0,
      streakBest: 0,
      todayXp: 0,
      dailyGoalXp: 30,
    });

    now = new Date("2026-12-03T17:00:00Z"); // 3 декабря, 23:00 Бишкек
    await solveChoice(user.token); // 8 XP 3-го
    now = new Date("2026-12-03T18:30:00Z"); // 4 декабря, 00:30 Бишкек
    await solveFill(user.token); // 15 + 10 XP 4-го

    expect(await getStats(user.token)).toEqual({
      xp: 33,
      level: 1,
      xpToNextLevel: 17,
      streakCurrent: 2,
      streakBest: 2,
      todayXp: 25,
      dailyGoalXp: 30,
    });

    await request(api.app).patch("/auth/me").set(auth(user.token)).send({ dailyGoalXp: 50 });
    expect((await getStats(user.token)).dailyGoalXp).toBe(50);
  });

  it("GET /auth/me показывает ту же текущую серию, что /stats", async () => {
    const user = await newUser();
    await solveChoice(user.token);

    now = new Date("2026-12-05T06:00:00Z");
    const me = await request(api.app).get("/auth/me").set(auth(user.token));
    expect(me.body.data.stats).toMatchObject({ xp: 8, level: 1, streakCurrent: 0, streakBest: 1, lastActiveDate: "2026-12-03" });
    expect((await getStats(user.token)).streakCurrent).toBe(0);
  });

  it("без токена → 401", async () => {
    expect((await request(api.app).get("/stats")).status).toBe(401);
  });
});

describe("GET /achievements", () => {
  it("весь каталог в порядке seed, полученные — с earnedAt; чужие не видны", async () => {
    const user = await newUser();
    const other = await newUser();
    now = new Date("2026-12-03T06:00:00Z");
    await solveChoice(user.token);
    await solveFill(user.token);

    const res = await request(api.app).get("/achievements").set(auth(user.token));
    expect(res.status).toBe(200);
    expect(codes(res.body.data)).toEqual(achievementCatalog.map((a) => a.code));
    expect(res.body.data[0]).toEqual({
      code: "first_lesson",
      title: "Первый шаг",
      description: "Завершите первый урок.",
      icon: "🚀",
      earned: true,
      earnedAt: "2026-12-03T06:00:00.000Z",
    });
    expect(res.body.data.filter((a: { earned: boolean }) => a.earned)).toHaveLength(1);
    expect(res.body.data[1]).toMatchObject({ code: "first_code", earned: false, earnedAt: null });

    const otherRes = await request(api.app).get("/achievements").set(auth(other.token));
    expect(otherRes.body.data.every((a: { earned: boolean }) => !a.earned)).toBe(true);
  });

  it("no_hints_5: на пятом задании без подсказок; задание с подсказкой не считается", async () => {
    const user = await newUser();
    await api.db.query("insert into hint_usage (user_id, exercise_id) values ($1, $2)", [user.id, ids.choice1]);
    await solveChoice(user.token); // с подсказкой
    await solveFill(user.token);
    await completeLesson(user.token, ids.l2);
    await submit(user.token, ids.fix3, { code: "const x = 1;" });
    const fourth = await submit(user.token, ids.code3, { code: "const x = 1;" }); // 3 без подсказок
    expect(codes(fourth.body.data.newAchievements)).not.toContain("no_hints_5");
    const fifth = await submit(user.token, ids.choice4, { index: 0 }); // 4 без подсказок
    expect(codes(fifth.body.data.newAchievements)).not.toContain("no_hints_5");

    await api.db.query("delete from hint_usage where user_id = $1", [user.id]);
    const other = await newUser();
    await solveChoice(other.token);
    await solveFill(other.token);
    await completeLesson(other.token, ids.l2);
    await submit(other.token, ids.fix3, { code: "const x = 1;" });
    await submit(other.token, ids.code3, { code: "const x = 1;" });
    const last = await submit(other.token, ids.choice4, { index: 0 });
    // module_done уже выдан за модуль 1 — повторно не выдаётся.
    expect(codes(last.body.data.newAchievements)).toEqual(["no_hints_5"]);
  });

  it("без токена → 401", async () => {
    expect((await request(api.app).get("/achievements")).status).toBe(401);
  });
});

describe("сбой начисления откатывает попытку", () => {
  it("без UPDATE на user_stats → 500, попытка и прогресс не сохраняются", async () => {
    const user = await newUser();
    const spy = vi.spyOn(logger, "error").mockImplementation(() => {});
    await api.db.query("revoke update (xp, level, streak_current, streak_best, last_active_date, updated_at) on user_stats from codequest_app");
    try {
      const res = await solveChoice(user.token);
      expect(res.status).toBe(500);
    } finally {
      await api.db.query(
        "grant update (xp, level, streak_current, streak_best, last_active_date, updated_at) on user_stats to codequest_app",
      );
      spy.mockRestore();
    }

    const { rows } = await api.db.query(
      "select (select count(*)::int from submissions where user_id = $1) as subs, (select count(*)::int from xp_events where user_id = $1) as xp",
      [user.id],
    );
    expect(rows[0]).toEqual({ subs: 0, xp: 0 });
  });
});

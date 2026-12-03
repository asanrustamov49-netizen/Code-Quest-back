import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEMO_USER_EMAIL, seedDemoUser } from "../seeds/demo-user";
import { createDb, type Db } from "../src/plugins/db";
import { verifyPassword } from "../src/plugins/password";
import { migrate, resetDatabase, startTestDatabase, type TestDatabase } from "./helpers/testDatabase";

let testDb: TestDatabase;
let db: Db;

beforeAll(async () => {
  testDb = await startTestDatabase();
  await resetDatabase(testDb.url);
  await migrate(testDb.url, "up");
  db = createDb(testDb.url);
});

beforeEach(async () => {
  await db.query("delete from users");
});

afterAll(async () => {
  await db?.close();
  await testDb?.stop();
});

async function demoRow() {
  const { rows } = await db.query<{ id: string; password_hash: string; name: string }>(
    "select id, password_hash, name from users where email = $1",
    [DEMO_USER_EMAIL],
  );
  return rows;
}

describe("seedDemoUser", () => {
  it("создаёт демо-пользователя с bcrypt-хешем, профилем и статистикой", async () => {
    const result = await seedDemoUser(db, "demo-password-1", 4);

    expect(result).toBe("created");
    const rows = await demoRow();
    expect(rows).toHaveLength(1);
    expect(await verifyPassword("demo-password-1", rows[0]!.password_hash)).toBe(true);
    const profile = await db.query("select 1 from user_profiles where user_id = $1", [rows[0]!.id]);
    const stats = await db.query("select 1 from user_stats where user_id = $1", [rows[0]!.id]);
    expect(profile.rowCount).toBe(1);
    expect(stats.rowCount).toBe(1);
  });

  it("повторный запуск с тем же паролем ничего не меняет (id и хеш те же)", async () => {
    await seedDemoUser(db, "demo-password-1", 4);
    const [before] = await demoRow();

    const result = await seedDemoUser(db, "demo-password-1", 4);

    expect(result).toBe("unchanged");
    const after = await demoRow();
    expect(after).toEqual([before]);
  });

  it("новый пароль меняет только хеш; id, профиль и прогресс сохраняются", async () => {
    await seedDemoUser(db, "demo-password-1", 4);
    const [before] = await demoRow();
    await db.query("update user_stats set xp = 120 where user_id = $1", [before!.id]);
    await db.query("update user_profiles set daily_goal_xp = 50 where user_id = $1", [before!.id]);

    const result = await seedDemoUser(db, "demo-password-2", 4);

    expect(result).toBe("updated");
    const [after] = await demoRow();
    expect(after!.id).toBe(before!.id);
    expect(await verifyPassword("demo-password-2", after!.password_hash)).toBe(true);
    const { rows } = await db.query(
      "select s.xp, p.daily_goal_xp from user_stats s join user_profiles p using (user_id) where user_id = $1",
      [before!.id],
    );
    expect(rows).toEqual([{ xp: 120, daily_goal_xp: 50 }]);
  });

  it("досоздаёт недостающие профиль и статистику у существующего демо-пользователя", async () => {
    await seedDemoUser(db, "demo-password-1", 4);
    const [user] = await demoRow();
    await db.query("delete from user_profiles where user_id = $1", [user!.id]);
    await db.query("delete from user_stats where user_id = $1", [user!.id]);

    await seedDemoUser(db, "demo-password-1", 4);

    const profile = await db.query("select 1 from user_profiles where user_id = $1", [user!.id]);
    const stats = await db.query("select 1 from user_stats where user_id = $1", [user!.id]);
    expect(profile.rowCount).toBe(1);
    expect(stats.rowCount).toBe(1);
  });

  it("не трогает других пользователей", async () => {
    await db.query("insert into users (email, password_hash, name) values ('other@codequest.dev', 'x', 'Другой')");

    await seedDemoUser(db, "demo-password-1", 4);

    const { rows } = await db.query("select email from users order by email");
    expect(rows).toEqual([{ email: DEMO_USER_EMAIL }, { email: "other@codequest.dev" }]);
  });
});

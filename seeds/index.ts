import { parseSeedEnv } from "../src/config/env";
import { checkDbConnection, createDb, describeDbError } from "../src/plugins/db";
import { logger } from "../src/plugins/logger";
import { ADMIN_USER_EMAIL, DEMO_USER_EMAIL, seedAdminUser, seedDemoUser } from "./demo-user";
import { seedDatabase } from "./seedDatabase";

/** CLI: `npm run seed`. Требует применённых миграций (`npm run migrate`). */
async function main(): Promise<void> {
  const env = parseSeedEnv(process.env);
  const db = createDb(env.DATABASE_URL);

  try {
    await checkDbConnection(db);
    const summary = await seedDatabase(db);
    logger.info("Seed выполнен", summary);

    if (env.DEMO_USER_PASSWORD) {
      const demo = await seedDemoUser(db, env.DEMO_USER_PASSWORD);
      logger.info("Демо-аккаунт", { email: DEMO_USER_EMAIL, result: demo });
    } else {
      logger.info("Демо-аккаунт пропущен: DEMO_USER_PASSWORD не задан");
    }

    if (env.ADMIN_USER_PASSWORD) {
      const admin = await seedAdminUser(db, env.ADMIN_USER_PASSWORD);
      logger.info("Администратор", { email: ADMIN_USER_EMAIL, result: admin });
    } else {
      logger.info("Администратор пропущен: ADMIN_USER_PASSWORD не задан");
    }
  } finally {
    await db.close();
  }
}

main().catch((error: unknown) => {
  logger.error("Seed не выполнен", { reason: describeDbError(error) });
  process.exitCode = 1;
});

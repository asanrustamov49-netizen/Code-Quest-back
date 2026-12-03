import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Тесты БД поднимают PostgreSQL (PGlite) — первый запуск в файле может занять пару секунд.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // С внешней базой (TEST_DATABASE_URL) файлы делят одну схему — запускаем их последовательно.
    // С PGlite у каждого файла своя база, параллельность безопасна.
    fileParallelism: !process.env.TEST_DATABASE_URL,
  },
});

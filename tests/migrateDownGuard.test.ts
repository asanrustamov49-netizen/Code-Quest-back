import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkMigrateDownAllowed } from "../scripts/migrateDownGuard";

const LOCAL_URL = "postgres://postgres:secret@localhost:5432/codequest";
const SUPABASE_URL = "postgres://postgres:topsecret@db.abcdefgh.supabase.co:5432/postgres";

describe("защита migrate:down — правила", () => {
  it("разрешает откат локальной базы вне production", () => {
    expect(checkMigrateDownAllowed({ DATABASE_URL: LOCAL_URL })).toEqual({ allowed: true });
    expect(checkMigrateDownAllowed({ NODE_ENV: "development", DATABASE_URL: LOCAL_URL })).toEqual({ allowed: true });
  });

  it("запрещает откат при NODE_ENV=production", () => {
    const result = checkMigrateDownAllowed({ NODE_ENV: "production", DATABASE_URL: LOCAL_URL });

    expect(result.allowed).toBe(false);
    expect(result).toMatchObject({ reason: expect.stringContaining("NODE_ENV=production") });
  });

  it.each([
    "postgres://postgres:secret@db.abcdefgh.supabase.co:5432/postgres",
    "postgres://postgres.abcdefgh:secret@aws-0-eu-central-1.pooler.supabase.com:5432/postgres",
  ])("запрещает откат базы Supabase даже вне production: %s", (url) => {
    const result = checkMigrateDownAllowed({ NODE_ENV: "development", DATABASE_URL: url });

    expect(result.allowed).toBe(false);
    expect(result).toMatchObject({ reason: expect.stringContaining("Supabase") });
  });

  it("не показывает строку подключения и пароль в причине отказа", () => {
    const result = checkMigrateDownAllowed({ NODE_ENV: "production", DATABASE_URL: SUPABASE_URL });

    expect(JSON.stringify(result)).not.toContain("topsecret");
    expect(JSON.stringify(result)).not.toContain("abcdefgh");
  });

  it("значения из .env учитываются: production и Supabase в .env тоже запрещают откат", () => {
    expect(checkMigrateDownAllowed({}, { NODE_ENV: "production", DATABASE_URL: LOCAL_URL }).allowed).toBe(false);
    expect(checkMigrateDownAllowed({}, { DATABASE_URL: SUPABASE_URL }).allowed).toBe(false);
  });

  it("окружение команды важнее .env (как у node --env-file)", () => {
    expect(checkMigrateDownAllowed({ DATABASE_URL: LOCAL_URL }, { DATABASE_URL: SUPABASE_URL })).toEqual({
      allowed: true,
    });
    expect(checkMigrateDownAllowed({ DATABASE_URL: SUPABASE_URL }, { DATABASE_URL: LOCAL_URL }).allowed).toBe(false);
  });

  it("явное временное подтверждение в окружении команды снимает запрет и помечается как override", () => {
    expect(
      checkMigrateDownAllowed({ NODE_ENV: "production", DATABASE_URL: SUPABASE_URL, ALLOW_PRODUCTION_MIGRATE_DOWN: "yes" }),
    ).toEqual({ allowed: true, override: true });
  });

  it("подтверждение не нужно и не помечается, если база не production", () => {
    expect(checkMigrateDownAllowed({ DATABASE_URL: LOCAL_URL, ALLOW_PRODUCTION_MIGRATE_DOWN: "yes" })).toEqual({
      allowed: true,
    });
  });

  it("другие значения подтверждения не принимаются", () => {
    expect(
      checkMigrateDownAllowed({ NODE_ENV: "production", DATABASE_URL: LOCAL_URL, ALLOW_PRODUCTION_MIGRATE_DOWN: "1" })
        .allowed,
    ).toBe(false);
  });

  it("подтверждение из .env НЕ принимается: постоянное разрешение запрещено", () => {
    const result = checkMigrateDownAllowed(
      {},
      { NODE_ENV: "production", DATABASE_URL: SUPABASE_URL, ALLOW_PRODUCTION_MIGRATE_DOWN: "yes" },
    );

    expect(result.allowed).toBe(false);
    expect(result).toMatchObject({ reason: expect.stringContaining(".env") });
  });

  it("флаг в .env блокирует откат даже вместе с временным подтверждением и даже для локальной базы", () => {
    expect(
      checkMigrateDownAllowed(
        { ALLOW_PRODUCTION_MIGRATE_DOWN: "yes" },
        { DATABASE_URL: SUPABASE_URL, ALLOW_PRODUCTION_MIGRATE_DOWN: "yes" },
      ).allowed,
    ).toBe(false);
    expect(checkMigrateDownAllowed({}, { DATABASE_URL: LOCAL_URL, ALLOW_PRODUCTION_MIGRATE_DOWN: "no" }).allowed).toBe(
      false,
    );
  });

  it("некорректная или пустая DATABASE_URL не роняет проверку (ошибку покажет node-pg-migrate)", () => {
    expect(checkMigrateDownAllowed({ DATABASE_URL: "not a url" })).toEqual({ allowed: true });
    expect(checkMigrateDownAllowed({})).toEqual({ allowed: true });
  });
});

describe("защита migrate:down — CLI (без подключения к БД)", () => {
  const execFileAsync = promisify(execFile);
  const tsxCli = path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
  const guardScript = path.join(process.cwd(), "scripts", "migrateDownGuard.ts");
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "cq-guard-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** Запускает guard в каталоге `dir` (там лежит тестовый .env) с заданным окружением. */
  async function runGuard(env: Record<string, string>): Promise<{ code: number; stderr: string; stdout: string }> {
    const baseEnv = { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "" };
    try {
      const { stdout, stderr } = await execFileAsync(process.execPath, [tsxCli, guardScript], {
        cwd: dir,
        env: { ...baseEnv, ...env },
      });
      return { code: 0, stdout, stderr };
    } catch (error) {
      const failed = error as { code: number; stdout: string; stderr: string };
      return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
    }
  }

  it("Supabase в .env → выход 1 с объяснением", async () => {
    await writeFile(path.join(dir, ".env"), `DATABASE_URL=${SUPABASE_URL}\n`);

    const result = await runGuard({});

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("migrate:down отменён");
    expect(result.stderr).not.toContain("topsecret");
  });

  it("флаг в .env → выход 1, даже если сам флаг = yes", async () => {
    await writeFile(path.join(dir, ".env"), `DATABASE_URL=${SUPABASE_URL}\nALLOW_PRODUCTION_MIGRATE_DOWN=yes\n`);

    const result = await runGuard({});

    expect(result.code).toBe(1);
    expect(result.stderr).toContain(".env");
  });

  it("временный флаг в окружении команды → выход 0 и предупреждение", async () => {
    await writeFile(path.join(dir, ".env"), `DATABASE_URL=${SUPABASE_URL}\n`);

    const result = await runGuard({ ALLOW_PRODUCTION_MIGRATE_DOWN: "yes" });

    expect(result.code).toBe(0);
    expect(result.stderr).toContain("ВНИМАНИЕ");
  });

  it("без .env и с локальной базой → выход 0 молча", async () => {
    const result = await runGuard({ DATABASE_URL: LOCAL_URL });

    expect(result).toMatchObject({ code: 0, stderr: "" });
  });
});

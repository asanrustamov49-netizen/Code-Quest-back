import { fork, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

/**
 * Песочница для кода пользователей (B6). Код **никогда** не исполняется в процессе API:
 * на каждый запуск — отдельный процесс `runner` с пустым env, `--permission` (нет доступа к файлам,
 * дочерним процессам, workers, addons), лимитом памяти и жёстким kill по таймауту.
 * `node:vm` внутри runner — не граница безопасности сам по себе; защиту дают процесс и kill.
 */

export type TestCase = { name: string; call: string; expected: unknown; hidden?: boolean };

export type TestResult = {
  name: string;
  hidden: boolean;
  passed: boolean;
  expected: unknown;
  /** Отсутствует, если значение не вычислено (ошибка, undefined, таймаут). */
  actual?: unknown;
  error?: string;
};

export type SandboxStatus = "passed" | "failed" | "error" | "timeout";

export type SandboxResult = {
  status: SandboxStatus;
  tests: TestResult[];
  /** Вывод console.log, строки через \n, до 10 000 символов. */
  output: string;
  /** Для `error`: «Тип: сообщение» без stack. */
  error?: string;
};

export type Sandbox = {
  runTests(code: string, tests: TestCase[]): Promise<SandboxResult>;
};

export type SandboxOptions = {
  /** Лимит на код и все тесты вместе, мс (по умолчанию 2000). */
  timeoutMs?: number;
  /** Сколько процессов одновременно (по умолчанию 2). */
  concurrency?: number;
  /** Сколько запусков ждут в очереди; больше — `SandboxBusyError` (по умолчанию 20). */
  maxQueue?: number;
  /** Лимит кучи V8 процесса runner, МБ (по умолчанию 64). */
  memoryMb?: number;
};

/** Очередь переполнена — клиенту `503 SANDBOX_BUSY`. */
export class SandboxBusyError extends Error {
  constructor() {
    super("Очередь песочницы переполнена");
    this.name = "SandboxBusyError";
  }
}

/** Сбой самой песочницы (процесс не стартовал, нарушен протокол) — это 500, а не ошибка ученика. */
export class SandboxFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxFailure";
  }
}

/** После сборки рядом лежит runner.js; в dev/тестах — runner.ts (Node исполняет его сам, удаляя типы). */
function runnerPath(): string {
  const js = join(__dirname, "runner.js");
  return existsSync(js) ? js : join(__dirname, "runner.ts");
}

/** Сколько ждать запуска процесса до `ready`: на Windows и под нагрузкой fork бывает медленным. */
const STARTUP_TIMEOUT_MS = 10_000;
/** Запас на IPC сверх лимита выполнения, прежде чем убить процесс. */
const KILL_GRACE_MS = 500;

type RawCall = { value?: unknown; error?: unknown };
type RawResult = { type: "result"; status: "ok" | "error" | "timeout"; calls: RawCall[]; output: unknown; error?: unknown };

function isRawResult(message: unknown, count: number): message is RawResult {
  const m = message as Partial<RawResult> | null;
  return (
    typeof m === "object" &&
    m !== null &&
    m.type === "result" &&
    (m.status === "ok" || m.status === "error" || m.status === "timeout") &&
    Array.isArray(m.calls) &&
    m.calls.length === count
  );
}

function parseValue(raw: unknown): { ok: true; value: unknown } | { ok: false } {
  if (typeof raw !== "string") return { ok: false };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function buildResult(tests: TestCase[], raw: RawResult): SandboxResult {
  const output = typeof raw.output === "string" ? raw.output.slice(0, 10_000) : "";
  const results = tests.map((test, i): TestResult => {
    const call = raw.calls[i] ?? {};
    const base = { name: test.name, hidden: test.hidden === true, expected: test.expected };
    if (raw.status !== "ok") return { ...base, passed: false };
    if (typeof call.error === "string") return { ...base, passed: false, error: call.error.slice(0, 300) };
    const parsed = parseValue(call.value);
    if (!parsed.ok) return { ...base, passed: test.expected === undefined };
    return { ...base, passed: isDeepStrictEqual(parsed.value, test.expected), actual: parsed.value };
  });

  if (raw.status === "timeout") return { status: "timeout", tests: results, output };
  if (raw.status === "error") {
    return { status: "error", tests: results, output, error: typeof raw.error === "string" ? raw.error.slice(0, 300) : "Error" };
  }
  return { status: results.every((t) => t.passed) ? "passed" : "failed", tests: results, output };
}

function failedAll(tests: TestCase[], status: "error" | "timeout", error?: string): SandboxResult {
  const results = tests.map((t) => ({ name: t.name, hidden: t.hidden === true, passed: false, expected: t.expected }));
  return { status, tests: results, output: "", ...(error === undefined ? {} : { error }) };
}

export function createSandbox(options: SandboxOptions = {}): Sandbox {
  const timeoutMs = options.timeoutMs ?? 2000;
  const concurrency = options.concurrency ?? 2;
  const maxQueue = options.maxQueue ?? 20;
  const memoryMb = options.memoryMb ?? 64;
  const runner = runnerPath();

  let active = 0;
  const waiting: (() => void)[] = [];

  async function acquire(): Promise<void> {
    if (active < concurrency) {
      active += 1;
      return;
    }
    if (waiting.length >= maxQueue) throw new SandboxBusyError();
    await new Promise<void>((resolve) => waiting.push(resolve));
  }

  function release(): void {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  }

  function execute(code: string, tests: TestCase[]): Promise<SandboxResult> {
    return new Promise<SandboxResult>((resolve, reject) => {
      let child: ChildProcess;
      try {
        child = fork(runner, [], {
          env: {},
          execArgv: [`--max-old-space-size=${memoryMb}`, "--permission", `--allow-fs-read=${runner}`],
          stdio: ["ignore", "ignore", "ignore", "ipc"],
          serialization: "json",
        });
      } catch (error) {
        reject(new SandboxFailure(`Не удалось запустить песочницу: ${String(error)}`));
        return;
      }

      let ready = false;
      let settled = false;
      let timer: NodeJS.Timeout | undefined;

      const finish = (outcome: { result: SandboxResult } | { error: Error }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        if ("result" in outcome) resolve(outcome.result);
        else reject(outcome.error);
      };

      timer = setTimeout(() => finish({ error: new SandboxFailure("Песочница не запустилась вовремя") }), STARTUP_TIMEOUT_MS);

      child.on("message", (message: unknown) => {
        if (!ready) {
          if ((message as { type?: unknown } | null)?.type !== "ready") {
            finish({ error: new SandboxFailure("Нарушен протокол песочницы") });
            return;
          }
          ready = true;
          clearTimeout(timer);
          // Отсчёт — с момента, когда процесс готов, а не с постановки в очередь.
          timer = setTimeout(() => finish({ result: failedAll(tests, "timeout") }), timeoutMs + KILL_GRACE_MS);
          child.send({ code, calls: tests.map((t) => t.call), timeoutMs });
          return;
        }
        if (!isRawResult(message, tests.length)) {
          finish({ error: new SandboxFailure("Нарушен протокол песочницы") });
          return;
        }
        finish({ result: buildResult(tests, message) });
      });

      child.on("error", (error) => finish({ error: new SandboxFailure(`Ошибка процесса песочницы: ${error.message}`) }));

      child.on("exit", () => {
        if (!ready) {
          finish({ error: new SandboxFailure("Процесс песочницы завершился до запуска") });
          return;
        }
        // Процесс упал во время выполнения кода ученика (обычно — нехватка памяти).
        finish({ result: failedAll(tests, "error", "RangeError: Недостаточно памяти или аварийное завершение программы") });
      });
    });
  }

  return {
    async runTests(code, tests) {
      await acquire();
      try {
        return await execute(code, tests);
      } finally {
        release();
      }
    },
  };
}

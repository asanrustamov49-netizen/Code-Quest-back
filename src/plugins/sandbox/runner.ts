/**
 * Дочерний процесс песочницы (B6). Запускается из `plugins/sandbox/index.ts` через `fork` с пустым env,
 * `--permission` (без доступа к файлам, процессам, сети через addons/workers) и лимитом памяти.
 *
 * Протокол IPC: при старте → `{ type: "ready" }`; ← `{ code, calls, timeoutMs }`;
 * → `{ type: "result", status: "ok" | "error" | "timeout", calls: [{ value?: string (JSON), error?: string }], output, error? }`.
 * Значения из vm-контекста наружу передаются только строками (JSON) — объекты чужого контекста
 * в процесс не попадают. Этот файл ничего не подключает, кроме node:vm: его же исполняет Node
 * напрямую (.ts с удалением типов) в dev/тестах и как dist/…/runner.js в production.
 */
// CommonJS (пакет "type": "commonjs"): Node исполняет этот .ts как CJS, поэтому require, а не import.
const vm: typeof import("node:vm") = require("node:vm");

type RunRequest = { code: string; calls: string[]; timeoutMs: number };
type CallOutcome = { value?: string; error?: string };
type RunStatus = "ok" | "error" | "timeout";

const OUTPUT_LIMIT = 10_000;
/** Больше — не передаём: такой результат тестам не нужен, а IPC и ответ раздуются. */
const VALUE_LIMIT = 20_000;
const ERROR_LIMIT = 300;

/** Выполняется в контексте ДО кода ученика: console, сериализатор. Глобальные имена — неизменяемые. */
const SETUP = `(() => {
  const stringify = JSON.stringify;
  const push = Function.prototype.call.bind(Array.prototype.push);
  const join = Function.prototype.call.bind(Array.prototype.join);
  const map = Function.prototype.call.bind(Array.prototype.map);
  const toStr = String;
  const lines = [];
  let size = 0;
  const fmt = (v) => {
    if (typeof v === "string") return v;
    try { const s = typeof v === "object" && v !== null ? stringify(v) : toStr(v); return s === undefined ? toStr(v) : s; }
    catch { return toStr(v); }
  };
  const log = (...args) => {
    if (size >= ${OUTPUT_LIMIT}) return;
    const line = join(map(args, fmt), " ");
    size += line.length + 1;
    push(lines, line);
  };
  const console = Object.freeze({ log, info: log, warn: log, error: log, debug: log });
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, writable: false, configurable: false, enumerable: false });
  define("console", console);
  define("__cqSerialize", (v) => (v === undefined ? undefined : stringify(v)));
  return () => join(lines, "\\n");
})()`;

function errorText(error: unknown): string {
  let name = "Error";
  let message = "";
  try {
    const e = error as { name?: unknown; message?: unknown };
    if (typeof e === "object" && e !== null) {
      name = typeof e.name === "string" ? e.name : name;
      message = typeof e.message === "string" ? e.message : "";
    } else {
      message = String(error);
    }
  } catch {
    // Свойства ошибки из кода ученика могут бросать — тогда без текста.
  }
  return (message ? `${name}: ${message}` : name).slice(0, ERROR_LIMIT);
}

function isTimeout(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ERR_SCRIPT_EXECUTION_TIMEOUT";
}

function run(request: RunRequest) {
  const deadline = Date.now() + request.timeoutMs;
  const remaining = () => Math.max(1, deadline - Date.now());
  // DONT_CONTEXTIFY: глобальный объект — собственный объект нового контекста, а не объект этого
  // процесса. С обычным createContext({}) `this.constructor.constructor("return process")()`
  // возвращал process runner-а (проверено тестом).
  // microtaskMode: промисы выполняются внутри лимита времени; eval / new Function / wasm запрещены.
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY, {
    codeGeneration: { strings: false, wasm: false },
    microtaskMode: "afterEvaluate",
  });
  const readOutput = new vm.Script(SETUP).runInContext(context) as () => unknown;
  const output = () => {
    const text = readOutput();
    return typeof text === "string" ? text.slice(0, OUTPUT_LIMIT) : "";
  };

  let status: RunStatus = "ok";
  let error: string | undefined;
  try {
    new vm.Script(request.code, { filename: "solution.js" }).runInContext(context, { timeout: remaining() });
  } catch (e) {
    status = isTimeout(e) ? "timeout" : "error";
    error = status === "error" ? errorText(e) : undefined;
  }

  const calls: CallOutcome[] = [];
  for (const call of request.calls) {
    if (status !== "ok") {
      calls.push({});
      continue;
    }
    try {
      const value = new vm.Script(`__cqSerialize((${call}))`, { filename: "test.js" }).runInContext(context, { timeout: remaining() });
      if (typeof value !== "string") calls.push({});
      else if (value.length > VALUE_LIMIT) calls.push({ error: "Результат слишком большой" });
      else calls.push({ value });
    } catch (e) {
      if (isTimeout(e)) {
        status = "timeout";
        calls.push({});
      } else {
        calls.push({ error: errorText(e) });
      }
    }
  }

  return { type: "result", status, calls, output: output(), ...(error === undefined ? {} : { error }) };
}

process.on("message", (message: unknown) => {
  const request = message as RunRequest;
  const result = run(request);
  process.send?.(result, () => process.exit(0));
});

process.send?.({ type: "ready" });

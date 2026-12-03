import { AiUnusableResponseError, createAi, isAiConfigError, type AiClient, type AiRequest } from "./ai";
import { logger } from "./logger";

/**
 * Несколько AI-провайдеров для наставника с автоматическим переключением.
 *
 * Бесплатные Groq и Gemini вызываются через OpenAI-совместимый Chat Completions (без SDK, обычный
 * fetch). Цепочка пробует провайдеров по порядку: исчерпал лимит (429), отклонил ключ или упал —
 * запрос сразу уходит следующему, а сбойный провайдер пропускается, пока не истечёт пауза. Так
 * ученик не ждёт таймаута у провайдера, который заведомо не ответит. Все недоступны — сервис
 * наставника отвечает в офлайн-режиме.
 */

/** HTTP-ошибка провайдера. Тело ответа не сохраняется: в нём может быть что угодно. */
export class AiHttpError extends Error {
  constructor(
    readonly provider: string,
    readonly status: number,
    /** Из заголовка `retry-after` (секунды), если провайдер его прислал. */
    readonly retryAfterMs?: number,
  ) {
    super(`${provider}: HTTP ${status}`);
    this.name = "AiHttpError";
  }
}

export type CompatProvider = {
  /** Короткое имя для логов. */
  name: string;
  /** Полный адрес Chat Completions. */
  url: string;
  model: string;
  /** Поля тела, специфичные для провайдера (уровень рассуждений, лимит ответа). */
  extraBody?: Record<string, unknown>;
};

/**
 * Groq: самый быстрый (свои ускорители), бесплатный план с дневными лимитами.
 * `reasoning_effort: low` и без вывода рассуждений — ради скорости; поля — из docs Groq (reasoning).
 */
export const GROQ: CompatProvider = {
  name: "groq",
  url: "https://api.groq.com/openai/v1/chat/completions",
  model: "openai/gpt-oss-120b",
  extraBody: { reasoning_effort: "low", include_reasoning: false, max_completion_tokens: 2048 },
};

/**
 * Gemini: бесплатный тариф Google AI Studio. **На бесплатном тарифе Google использует запросы для
 * улучшения своих продуктов** (docs Gemini, pricing) — учитывать: туда уходят код и вопросы учеников.
 */
export const GEMINI: CompatProvider = {
  name: "gemini",
  url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  model: "gemini-3.5-flash-lite",
  extraBody: { reasoning_effort: "low" },
};

export type CompatConfig = CompatProvider & {
  apiKey: string;
  /** Таймаут одного запроса, мс. Короткий: при сбое быстрее перейти к следующему провайдеру. */
  timeoutMs?: number;
  /** Только для тестов: подмена fetch. */
  fetch?: typeof fetch;
};

type ChatCompletion = { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] };

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

/** Клиент OpenAI-совместимого Chat Completions (Groq, Gemini). */
export function createOpenAiCompatAi(config: CompatConfig): AiClient {
  const doFetch = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? 8_000;

  return {
    async complete({ system, prompt, history = [] }: AiRequest) {
      const res = await doFetch(config.url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify({
          model: config.model,
          messages: [{ role: "system", content: system }, ...history, { role: "user", content: prompt }],
          ...config.extraBody,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        await res.body?.cancel();
        throw new AiHttpError(config.name, res.status, parseRetryAfter(res.headers.get("retry-after")));
      }

      const data = (await res.json()) as ChatCompletion;
      const choice = data.choices?.[0];
      if (choice?.finish_reason === "length" || choice?.finish_reason === "content_filter") {
        throw new AiUnusableResponseError(`finish_reason=${String(choice.finish_reason)}`);
      }
      const text = typeof choice?.message?.content === "string" ? choice.message.content.trim() : "";
      if (!text) throw new AiUnusableResponseError("пустой текст");
      return text;
    },
  };
}

export type NamedAi = { name: string; client: AiClient };

/** Все провайдеры недоступны (на паузе или упали): сервис ответит в офлайн-режиме. */
export class AiUnavailableError extends Error {
  constructor(readonly failures: string[]) {
    super(`Все AI-провайдеры недоступны: ${failures.join("; ") || "все на паузе"}`);
    this.name = "AiUnavailableError";
  }
}

const RATE_LIMIT_PAUSE_MS = 60_000;
const MAX_PAUSE_MS = 60 * 60_000;
const CONFIG_PAUSE_MS = 10 * 60_000;
const FAILURE_PAUSE_MS = 30_000;

function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

/** retry-after из нашей ошибки или из ошибки SDK Claude (там есть заголовки ответа). */
function retryAfterOf(error: unknown): number | undefined {
  if (error instanceof AiHttpError) return error.retryAfterMs;
  const headers = (error as { headers?: unknown } | null)?.headers;
  return headers instanceof Headers ? parseRetryAfter(headers.get("retry-after")) : undefined;
}

/** Пауза для провайдера после ошибки (0 — без паузы) и вид ошибки для лога. */
function pauseFor(error: unknown): { pauseMs: number; kind: "rate_limit" | "config" | "failure" | "unusable" } {
  if (error instanceof AiUnusableResponseError) return { pauseMs: 0, kind: "unusable" };
  const status = statusOf(error);
  if (status === 429) return { pauseMs: Math.min(retryAfterOf(error) ?? RATE_LIMIT_PAUSE_MS, MAX_PAUSE_MS), kind: "rate_limit" };
  if ((status !== undefined && [400, 401, 403, 404].includes(status)) || isAiConfigError(error)) {
    return { pauseMs: CONFIG_PAUSE_MS, kind: "config" };
  }
  return { pauseMs: FAILURE_PAUSE_MS, kind: "failure" };
}

/**
 * Цепочка провайдеров. Состояние пауз — в памяти процесса (одного инстанса Render хватает).
 * `now` — только для тестов.
 */
export function createAiChain(providers: NamedAi[], options: { now?: () => number } = {}): AiClient {
  const now = options.now ?? Date.now;
  const pausedUntil = new Map<string, number>();

  return {
    async complete(request) {
      const failures: string[] = [];
      for (const { name, client } of providers) {
        if ((pausedUntil.get(name) ?? 0) > now()) continue;
        try {
          return await client.complete(request);
        } catch (error) {
          const { pauseMs, kind } = pauseFor(error);
          const status = statusOf(error);
          if (pauseMs > 0) pausedUntil.set(name, now() + pauseMs);
          failures.push(`${name}: ${kind}`);
          const meta = { provider: name, kind, ...(status === undefined ? {} : { status }), pauseMs };
          if (kind === "config") {
            logger.error("AI Mentor: провайдер отклонил запрос — проверьте ключ и модель; переключаемся на следующий", meta);
          } else {
            logger.warn("AI Mentor: провайдер не ответил, переключаемся на следующий", meta);
          }
        }
      }
      throw new AiUnavailableError(failures);
    },
  };
}

export type MentorAiKeys = {
  groqApiKey?: string | undefined;
  geminiApiKey?: string | undefined;
  anthropicApiKey?: string | undefined;
  groqModel?: string | undefined;
  geminiModel?: string | undefined;
};

/**
 * Цепочка из провайдеров, для которых задан ключ: Groq (быстрее всех) → Gemini → Claude (платный,
 * последним). Ни одного ключа — `ai` нет, наставник работает в офлайн-режиме.
 */
export function buildMentorAi(keys: MentorAiKeys): { ai: AiClient | undefined; providers: string[] } {
  const chain: NamedAi[] = [];
  if (keys.groqApiKey) {
    chain.push({ name: "groq", client: createOpenAiCompatAi({ ...GROQ, model: keys.groqModel ?? GROQ.model, apiKey: keys.groqApiKey }) });
  }
  if (keys.geminiApiKey) {
    chain.push({ name: "gemini", client: createOpenAiCompatAi({ ...GEMINI, model: keys.geminiModel ?? GEMINI.model, apiKey: keys.geminiApiKey }) });
  }
  if (keys.anthropicApiKey) chain.push({ name: "claude", client: createAi({ apiKey: keys.anthropicApiKey, timeoutMs: 10_000 }) });

  return { ai: chain.length > 0 ? createAiChain(chain) : undefined, providers: chain.map((p) => p.name) };
}

import Anthropic from "@anthropic-ai/sdk";

/** Модель AI Mentor — лёгкая и быстрая (PLAN, B8): подсказки короткие, важна скорость ответа. */
export const MENTOR_MODEL = "claude-haiku-5-5";

export type AiRequest = {
  /** Системный промпт (правила наставника). */
  system: string;
  /** Сообщение пользователя: задание, код, ошибка — уже собранные сервисом. */
  prompt: string;
  /** Предыдущие реплики диалога (`/mentor/chat`): начинаются с user, чередуются, заканчиваются assistant. */
  history?: ChatTurn[];
};

/** Реплика диалога с наставником. Только текст: API без состояния, историю присылает клиент. */
export type ChatTurn = { role: "user" | "assistant"; content: string };

/** Текстовый ответ модели. Любая неудача — исключение: решение о запасном варианте принимает сервис. */
export type AiClient = {
  complete(request: AiRequest): Promise<string>;
};

/** Модель ответила, но ответ нельзя показать (отказ, обрыв по лимиту, пустой текст). */
export class AiUnusableResponseError extends Error {
  constructor(readonly reason: string) {
    super(`AI-ответ непригоден: ${reason}`);
    this.name = "AiUnusableResponseError";
  }
}

export type AiConfig = {
  /** Ключ передаётся явно (из env.ts): клиент не должен сам подхватывать ключи и профили из окружения. */
  apiKey: string;
  model?: string;
  /** Таймаут одного запроса, мс. */
  timeoutMs?: number;
  /** Только для тестов: подмена HTTP-клиента SDK, чтобы проверить запрос и разбор ответа без сети. */
  fetch?: typeof fetch;
};

/**
 * Claude API через официальный SDK. Создаётся только в `index.ts` при заданном `ANTHROPIC_API_KEY`;
 * тесты передают свой `AiClient`.
 */
export function createAi({ apiKey, model = MENTOR_MODEL, timeoutMs = 15_000, fetch }: AiConfig): AiClient {
  const client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 1, ...(fetch ? { fetch } : {}) });

  return {
    async complete({ system, prompt, history = [] }) {
      // Haiku 5.5: адаптивное мышление включено по умолчанию и входит в max_tokens; effort low —
      // ради скорости: подсказка короткая. temperature / prefill / budget_tokens модель не принимает.
      const response = await client.messages.create({
        model,
        max_tokens: 4096,
        system,
        output_config: { effort: "low" },
        messages: [...history, { role: "user", content: prompt }],
      });

      if (response.stop_reason !== "end_turn") throw new AiUnusableResponseError(`stop_reason=${response.stop_reason}`);
      const text = response.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("")
        .trim();
      if (!text) throw new AiUnusableResponseError("пустой текст");
      return text;
    },
  };
}

/**
 * Сбой из-за настройки, а не временный: неверный ключ (401), нет доступа (403), модель или адрес
 * не найдены (404), запрос не принят (400). Повтор не поможет — нужен человек.
 */
export function isAiConfigError(error: unknown): boolean {
  return error instanceof Anthropic.APIError && [400, 401, 403, 404].includes(error.status ?? 0);
}

/** Описание сбоя для лога: статус и тип ошибки, без ключа и без текста промпта. */
export function describeAiError(error: unknown): Record<string, unknown> {
  if (error instanceof Anthropic.APIError) {
    return { kind: error.name, status: error.status ?? null };
  }
  if (error instanceof AiUnusableResponseError) return { kind: error.name, reason: error.reason };
  if (error instanceof Error && error.name === "AiUnavailableError") return { kind: error.name, reason: error.message };
  return { kind: error instanceof Error ? error.name : typeof error };
}

import Anthropic from "@anthropic-ai/sdk";

/** Модель AI Mentor — лёгкая и быстрая (PLAN, B8): подсказки короткие, важна скорость ответа. */
export const MENTOR_MODEL = "claude-haiku-5-5";

export type AiRequest = {
  /** Системный промпт (правила наставника). */
  system: string;
  /** Сообщение пользователя: задание, код, ошибка — уже собранные сервисом. */
  prompt: string;
};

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
    async complete({ system, prompt }) {
      // Haiku 5.5: адаптивное мышление включено по умолчанию и входит в max_tokens; effort low —
      // ради скорости: подсказка короткая. temperature / prefill / budget_tokens модель не принимает.
      const response = await client.messages.create({
        model,
        max_tokens: 4096,
        system,
        output_config: { effort: "low" },
        messages: [{ role: "user", content: prompt }],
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

/** Описание сбоя для лога: статус и тип ошибки, без ключа и без текста промпта. */
export function describeAiError(error: unknown): Record<string, unknown> {
  if (error instanceof Anthropic.APIError) {
    return { kind: error.name, status: error.status ?? null };
  }
  if (error instanceof AiUnusableResponseError) return { kind: error.name, reason: error.reason };
  return { kind: error instanceof Error ? error.name : typeof error };
}

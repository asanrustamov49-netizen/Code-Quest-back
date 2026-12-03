import { describe, expect, it } from "vitest";
import { createAi, describeAiError, MENTOR_MODEL } from "../src/plugins/ai";

/**
 * Плагин AI через настоящий SDK, но с подменённым fetch: проверяем, что уходит в Claude API
 * и как разбирается ответ. Сеть не используется.
 */
type Captured = { url: string; headers: Headers; body: Record<string, unknown> };

function fakeFetch(status: number, payload: unknown) {
  const calls: Captured[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fn, calls };
}

function message(content: unknown[], stopReason = "end_turn") {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: MENTOR_MODEL,
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
  };
}

describe("plugins/ai (createAi)", () => {
  it("запрос: модель, system, сообщение пользователя, effort low; без temperature и budget_tokens", async () => {
    const fake = fakeFetch(200, message([{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: "  Подсказка  " }]));
    const ai = createAi({ apiKey: "test-key", fetch: fake.fn });

    expect(await ai.complete({ system: "правила", prompt: "задание" })).toBe("Подсказка");

    const [call] = fake.calls;
    expect(call!.url).toMatch(/\/v1\/messages$/);
    // SDK 1.x передаёт ключ как Bearer-токен; явный apiKey важнее ключей и профилей из окружения.
    expect(call!.headers.get("authorization")).toBe("Bearer test-key");
    expect(call!.body).toMatchObject({
      model: "claude-haiku-5-5",
      system: "правила",
      messages: [{ role: "user", content: "задание" }],
      output_config: { effort: "low" },
    });
    expect(call!.body.max_tokens).toBeGreaterThanOrEqual(1024);
    for (const key of ["temperature", "top_p", "top_k", "thinking"]) expect(call!.body, key).not.toHaveProperty(key);
  });

  it("история диалога уходит предыдущими сообщениями, новый вопрос — последним", async () => {
    const fake = fakeFetch(200, message([{ type: "text", text: "ок" }]));
    const ai = createAi({ apiKey: "test-key", fetch: fake.fn });
    const history = [
      { role: "user" as const, content: "вопрос 1" },
      { role: "assistant" as const, content: "ответ 1" },
    ];

    await ai.complete({ system: "правила", prompt: "вопрос 2", history });

    expect(fake.calls[0]!.body.messages).toEqual([...history, { role: "user", content: "вопрос 2" }]);
  });

  it("отказ модели, обрыв по max_tokens и пустой текст → ошибка (сервис покажет запасную подсказку)", async () => {
    const cases = [
      message([], "refusal"),
      message([{ type: "text", text: "обрывок" }], "max_tokens"),
      message([{ type: "text", text: "   " }]),
    ];
    for (const payload of cases) {
      const ai = createAi({ apiKey: "k", fetch: fakeFetch(200, payload).fn });
      const error = await ai.complete({ system: "s", prompt: "p" }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(describeAiError(error)).toMatchObject({ kind: "AiUnusableResponseError" });
    }
  });

  it("ошибка API (400) → исключение; в описании для лога — только тип и статус", async () => {
    const fake = fakeFetch(400, { type: "error", error: { type: "invalid_request_error", message: "bad model" } });
    const ai = createAi({ apiKey: "secret-key-value", fetch: fake.fn });

    const error = await ai.complete({ system: "s", prompt: "текст промпта" }).catch((e: unknown) => e);
    const described = describeAiError(error);
    expect(described).toEqual({ kind: "BadRequestError", status: 400 });
    expect(JSON.stringify(described)).not.toMatch(/secret-key-value|текст промпта/);
    expect(fake.calls).toHaveLength(1); // 400 не повторяется
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiUnusableResponseError, type AiClient, type AiRequest } from "../src/plugins/ai";
import { AiHttpError, buildMentorAi, createAiChain, createOpenAiCompatAi, GEMINI, GROQ } from "../src/plugins/aiProviders";
import { logger } from "../src/plugins/logger";

/**
 * Бесплатные провайдеры (Groq, Gemini) через OpenAI-совместимый Chat Completions и цепочка
 * с автоматическим переключением: исчерпал лимит или упал — запрос уходит следующему.
 * Сеть не используется: fetch подменяется.
 */

type Captured = { url: string; headers: Headers; body: Record<string, unknown> };

function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: Captured[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    return respond();
  }) as typeof fetch;
  return { fn, calls };
}

const json = (status: number, payload: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json", ...headers } });

const completion = (content: string | null, finishReason = "stop") => ({
  choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: finishReason }],
});

const REQUEST: AiRequest = {
  system: "правила",
  prompt: "вопрос 2",
  history: [
    { role: "user", content: "вопрос 1" },
    { role: "assistant", content: "ответ 1" },
  ],
};

describe("createOpenAiCompatAi (Groq, Gemini)", () => {
  it("запрос: URL, Bearer-ключ, модель, system первым, история, новый вопрос последним, доп. поля провайдера", async () => {
    const fake = fakeFetch(() => json(200, completion("  Ответ  ")));
    const ai = createOpenAiCompatAi({ ...GROQ, apiKey: "gsk-test", fetch: fake.fn });

    expect(await ai.complete(REQUEST)).toBe("Ответ");

    const call = fake.calls[0]!;
    expect(call.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(call.headers.get("authorization")).toBe("Bearer gsk-test");
    expect(call.body).toMatchObject({
      model: "openai/gpt-oss-120b",
      messages: [
        { role: "system", content: "правила" },
        { role: "user", content: "вопрос 1" },
        { role: "assistant", content: "ответ 1" },
        { role: "user", content: "вопрос 2" },
      ],
      reasoning_effort: "low",
      include_reasoning: false,
    });
  });

  it("Gemini: OpenAI-совместимый адрес и модель Flash-Lite; модель можно заменить", async () => {
    const fake = fakeFetch(() => json(200, completion("ок")));
    await createOpenAiCompatAi({ ...GEMINI, apiKey: "g-key", fetch: fake.fn }).complete(REQUEST);
    await createOpenAiCompatAi({ ...GEMINI, model: "другая-модель", apiKey: "g-key", fetch: fake.fn }).complete(REQUEST);

    expect(fake.calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    expect(fake.calls[0]!.body.model).toBe("gemini-3.5-flash-lite");
    expect(fake.calls[1]!.body.model).toBe("другая-модель");
  });

  it("429 → AiHttpError со статусом и retry-after в мс; 500 → AiHttpError; тело ошибки в сообщение не попадает", async () => {
    const limited = createOpenAiCompatAi({ ...GROQ, apiKey: "k", fetch: fakeFetch(() => json(429, { error: { message: "SECRET_BODY" } }, { "retry-after": "7" })).fn });
    const broken = createOpenAiCompatAi({ ...GROQ, apiKey: "k", fetch: fakeFetch(() => json(500, { error: "SECRET_BODY" })).fn });

    const e429 = await limited.complete(REQUEST).catch((e: unknown) => e);
    const e500 = await broken.complete(REQUEST).catch((e: unknown) => e);

    expect(e429).toBeInstanceOf(AiHttpError);
    expect(e429).toMatchObject({ provider: "groq", status: 429, retryAfterMs: 7_000 });
    expect(e500).toMatchObject({ status: 500, retryAfterMs: undefined });
    expect(String((e429 as Error).message)).not.toContain("SECRET_BODY");
  });

  it("пустой ответ или обрыв по длине → AiUnusableResponseError", async () => {
    for (const payload of [completion(""), completion(null), completion("обрывок", "length"), { choices: [] }]) {
      const ai = createOpenAiCompatAi({ ...GROQ, apiKey: "k", fetch: fakeFetch(() => json(200, payload)).fn });
      await expect(ai.complete(REQUEST)).rejects.toBeInstanceOf(AiUnusableResponseError);
    }
  });

  it("не ответил за timeoutMs → ошибка, а не зависание", async () => {
    const hang = ((_: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      })) as typeof fetch;
    const ai = createOpenAiCompatAi({ ...GROQ, apiKey: "k", timeoutMs: 50, fetch: hang });

    const started = Date.now();
    await expect(ai.complete(REQUEST)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

/** Провайдер-заглушка: отвечает по очереди из списка (текст или ошибка). */
function stub(...replies: (string | Error)[]) {
  const calls: AiRequest[] = [];
  const client: AiClient = {
    async complete(req) {
      calls.push(req);
      const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
  return { client, calls };
}

describe("createAiChain — переключение между провайдерами", () => {
  let now = 1_000_000;
  const clock = () => now;
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    now = 1_000_000;
    warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    error = vi.spyOn(logger, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  it("первый ответил — остальные не вызываются", async () => {
    const a = stub("от первого");
    const b = stub("от второго");
    const chain = createAiChain([{ name: "a", client: a.client }, { name: "b", client: b.client }], { now: clock });

    expect(await chain.complete(REQUEST)).toBe("от первого");
    expect(b.calls).toHaveLength(0);
  });

  it("лимит (429) → сразу следующий; исчерпанный пропускается до конца retry-after, потом снова первый", async () => {
    const a = stub(new AiHttpError("a", 429, 30_000), "снова первый");
    const b = stub("от второго");
    const chain = createAiChain([{ name: "a", client: a.client }, { name: "b", client: b.client }], { now: clock });

    expect(await chain.complete(REQUEST)).toBe("от второго");
    now += 10_000;
    expect(await chain.complete(REQUEST)).toBe("от второго");
    expect(a.calls).toHaveLength(1); // пока лимит не сброшен — первого не дёргаем, ответ без задержки

    now += 21_000;
    expect(await chain.complete(REQUEST)).toBe("снова первый");
    expect(a.calls).toHaveLength(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("переключ"), expect.objectContaining({ provider: "a", status: 429 }));
  });

  it("429 без retry-after — пауза 60 с; сбой сервера или таймаут — пауза 30 с", async () => {
    const a = stub(new AiHttpError("a", 429), "a");
    const b = stub(new AiHttpError("b", 503), "b");
    const c = stub("c");
    const chain = createAiChain(
      [
        { name: "a", client: a.client },
        { name: "b", client: b.client },
        { name: "c", client: c.client },
      ],
      { now: clock },
    );

    expect(await chain.complete(REQUEST)).toBe("c");
    now += 31_000;
    expect(await chain.complete(REQUEST)).toBe("b");
    now += 30_000;
    expect(await chain.complete(REQUEST)).toBe("a");
  });

  it("ошибка настройки (401 — неверный ключ) → провайдер отключается на 10 минут, в лог — error", async () => {
    const a = stub(new AiHttpError("a", 401), "a");
    const b = stub("b");
    const chain = createAiChain([{ name: "a", client: a.client }, { name: "b", client: b.client }], { now: clock });

    expect(await chain.complete(REQUEST)).toBe("b");
    now += 9 * 60_000;
    expect(await chain.complete(REQUEST)).toBe("b");
    now += 2 * 60_000;
    expect(await chain.complete(REQUEST)).toBe("a");
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/ключ/), expect.objectContaining({ provider: "a", status: 401 }));
  });

  it("непригодный ответ (пусто, обрыв) — следующий провайдер, но без паузы", async () => {
    const a = stub(new AiUnusableResponseError("пустой текст"), "a");
    const b = stub("b");
    const chain = createAiChain([{ name: "a", client: a.client }, { name: "b", client: b.client }], { now: clock });

    expect(await chain.complete(REQUEST)).toBe("b");
    expect(await chain.complete(REQUEST)).toBe("a");
  });

  it("все упали → ошибка (сервис ответит офлайн); все на паузе → ошибка сразу, без запросов", async () => {
    const a = stub(new AiHttpError("a", 429));
    const b = stub(new Error("сеть"));
    const chain = createAiChain([{ name: "a", client: a.client }, { name: "b", client: b.client }], { now: clock });

    await expect(chain.complete(REQUEST)).rejects.toThrow(/все AI-провайдеры/i);
    await expect(chain.complete(REQUEST)).rejects.toThrow(/все AI-провайдеры/i);
    expect(a.calls).toHaveLength(1);
    expect(b.calls).toHaveLength(1);
  });

  it("история и system передаются провайдеру без изменений", async () => {
    const a = stub("ok");
    await createAiChain([{ name: "a", client: a.client }], { now: clock }).complete(REQUEST);
    expect(a.calls[0]).toEqual(REQUEST);
  });
});

describe("buildMentorAi — цепочка из заданных ключей", () => {
  it("порядок: Groq (быстрый) → Gemini → Claude; только провайдеры с ключом", async () => {

    expect(buildMentorAi({}).providers).toEqual([]);
    expect(buildMentorAi({}).ai).toBeUndefined();
    expect(buildMentorAi({ geminiApiKey: "g" }).providers).toEqual(["gemini"]);
    expect(buildMentorAi({ anthropicApiKey: "a", geminiApiKey: "g", groqApiKey: "q" }).providers).toEqual(["groq", "gemini", "claude"]);
    expect(buildMentorAi({ groqApiKey: "q" }).ai).toBeDefined();
  });
});

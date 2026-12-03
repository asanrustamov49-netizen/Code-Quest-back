import { describe, expect, it } from "vitest";
import { parseEnv, parseSeedEnv } from "../src/config/env";

const DATABASE_URL = "postgres://user:secret-password@localhost:5432/codequest";
const JWT_SECRET = "test-secret-0123456789abcdef0123456789";

/** Минимальный валидный набор переменных + переопределения. */
function envWith(overrides: Record<string, string | undefined> = {}) {
  return { DATABASE_URL, JWT_SECRET, ...overrides };
}

describe("parseEnv: JWT", () => {
  it("JWT_SECRET обязательна и нет значения по умолчанию", () => {
    expect(() => parseEnv({ DATABASE_URL })).toThrow(/JWT_SECRET/);
  });

  it("JWT_SECRET короче 32 символов отклоняется, а значение не попадает в сообщение", () => {
    let message = "";
    try {
      parseEnv(envWith({ JWT_SECRET: "short-top-secret" }));
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/JWT_SECRET/);
    expect(message).not.toContain("short-top-secret");
  });

  it("JWT_EXPIRES_IN по умолчанию 7d", () => {
    expect(parseEnv(envWith()).JWT_EXPIRES_IN).toBe("7d");
  });

  it.each(["15m", "12h", "7d", "3600s"])("JWT_EXPIRES_IN=%s принимается", (value) => {
    expect(parseEnv(envWith({ JWT_EXPIRES_IN: value })).JWT_EXPIRES_IN).toBe(value);
  });

  it.each(["", "7 days", "-1d", "abc", "0d"])("JWT_EXPIRES_IN=%j отклоняется", (value) => {
    expect(() => parseEnv(envWith({ JWT_EXPIRES_IN: value }))).toThrow(/JWT_EXPIRES_IN/);
  });
});

describe("parseSeedEnv (npm run seed)", () => {
  it("требует только DATABASE_URL: JWT_SECRET и CORS_ORIGINS не нужны даже в production", () => {
    const env = parseSeedEnv({ DATABASE_URL, NODE_ENV: "production" });

    expect(env.DATABASE_URL).toBe(DATABASE_URL);
    expect(env.DEMO_USER_PASSWORD).toBeUndefined();
  });

  it("DEMO_USER_PASSWORD необязательна; если задана — от 8 символов", () => {
    expect(parseSeedEnv({ DATABASE_URL, DEMO_USER_PASSWORD: "demo-pass-123" }).DEMO_USER_PASSWORD).toBe(
      "demo-pass-123",
    );
    expect(() => parseSeedEnv({ DATABASE_URL, DEMO_USER_PASSWORD: "short" })).toThrow(/DEMO_USER_PASSWORD/);
  });

  it("пустая DEMO_USER_PASSWORD считается незаданной", () => {
    expect(parseSeedEnv({ DATABASE_URL, DEMO_USER_PASSWORD: "" }).DEMO_USER_PASSWORD).toBeUndefined();
  });

  it("без DATABASE_URL падает", () => {
    expect(() => parseSeedEnv({})).toThrow(/DATABASE_URL/);
  });
});

describe("parseEnv", () => {
  it("подставляет значения по умолчанию", () => {
    const env = parseEnv(envWith());

    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe("development");
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:3000"]);
    expect(env.DATABASE_URL).toBe(DATABASE_URL);
  });

  it("падает с понятным сообщением на некорректном PORT", () => {
    expect(() => parseEnv(envWith({ PORT: "abc" }))).toThrow(/PORT/);
  });

  it("падает на неизвестном NODE_ENV", () => {
    expect(() => parseEnv(envWith({ NODE_ENV: "prod" }))).toThrow(/NODE_ENV/);
  });
});

const APP_URL = "postgres://codequest_api:app-secret-pw@localhost:5432/codequest";

describe("parseEnv: APP_DATABASE_URL (подключение API ролью приложения)", () => {
  it("вне production без неё API подключается по DATABASE_URL", () => {
    expect(parseEnv(envWith()).APP_DATABASE_URL).toBe(DATABASE_URL);
  });

  it("если задана — используется она, а строка владельца (DATABASE_URL) API не нужна", () => {
    const env = parseEnv({ APP_DATABASE_URL: APP_URL, JWT_SECRET });

    expect(env.APP_DATABASE_URL).toBe(APP_URL);
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it("в production обязательна, даже если есть DATABASE_URL", () => {
    expect(() =>
      parseEnv(envWith({ NODE_ENV: "production", CORS_ORIGINS: "https://codequest.vercel.app" })),
    ).toThrow(/APP_DATABASE_URL.*production/);
  });

  it("в production без DATABASE_URL работает", () => {
    const env = parseEnv({
      NODE_ENV: "production",
      CORS_ORIGINS: "https://codequest.vercel.app",
      APP_DATABASE_URL: APP_URL,
      JWT_SECRET,
      TRUST_PROXY: "1",
    });

    expect(env.APP_DATABASE_URL).toBe(APP_URL);
  });

  it("отклоняет не-PostgreSQL URL и не показывает значение", () => {
    let message = "";
    try {
      parseEnv(envWith({ APP_DATABASE_URL: "mysql://u:app-top-secret@h/db" }));
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/APP_DATABASE_URL/);
    expect(message).not.toContain("app-top-secret");
  });
});

describe("parseEnv: DATABASE_URL", () => {
  it("обязательна, если не задана APP_DATABASE_URL", () => {
    expect(() => parseEnv({ JWT_SECRET })).toThrow(/DATABASE_URL/);
  });

  it("принимает postgres:// и postgresql://", () => {
    expect(parseEnv(envWith({ DATABASE_URL: "postgresql://u:p@h:5432/db" })).DATABASE_URL).toBe(
      "postgresql://u:p@h:5432/db",
    );
  });

  it("отклоняет не-PostgreSQL URL и не показывает значение (там может быть пароль)", () => {
    const bad = "mysql://user:top-secret@localhost/db";
    let message = "";
    try {
      parseEnv(envWith({ DATABASE_URL: bad }));
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/DATABASE_URL/);
    expect(message).not.toContain("top-secret");
  });
});

describe("parseEnv: CORS_ORIGINS", () => {
  it("разбирает список через запятую и обрезает пробелы", () => {
    const env = parseEnv(envWith({ CORS_ORIGINS: "http://localhost:3000, https://codequest.vercel.app" }));

    expect(env.CORS_ORIGINS).toEqual(["http://localhost:3000", "https://codequest.vercel.app"]);
  });

  it("в test без значения тоже разрешён только localhost:3000", () => {
    expect(parseEnv(envWith({ NODE_ENV: "test" })).CORS_ORIGINS).toEqual(["http://localhost:3000"]);
  });

  it("в production обязательна", () => {
    expect(() => parseEnv(envWith({ NODE_ENV: "production" }))).toThrow(/CORS_ORIGINS.*production/);
  });

  it("в production принимает явный список", () => {
    const env = parseEnv(
      envWith({ NODE_ENV: "production", CORS_ORIGINS: "https://codequest.vercel.app", APP_DATABASE_URL: APP_URL, TRUST_PROXY: "1" }),
    );

    expect(env.CORS_ORIGINS).toEqual(["https://codequest.vercel.app"]);
  });

  it.each([
    ["wildcard", "*"],
    ["wildcard в списке", "http://localhost:3000,*"],
    ["завершающий слеш", "http://localhost:3000/"],
    ["путь", "https://codequest.vercel.app/app"],
    ["query", "https://codequest.vercel.app?x=1"],
    ["fragment", "https://codequest.vercel.app#top"],
    ["не URL", "localhost:3000"],
    ["не http(s)", "ftp://codequest.app"],
    ["пустая строка", ""],
    ["пустой элемент", "http://localhost:3000,,https://codequest.vercel.app"],
    ["только пробелы", "   "],
  ])("отклоняет: %s (%s)", (_name, value) => {
    expect(() => parseEnv(envWith({ CORS_ORIGINS: value }))).toThrow(/CORS_ORIGINS/);
  });
});

describe("parseEnv: TRUST_PROXY (B10)", () => {
  const production = { NODE_ENV: "production", CORS_ORIGINS: "https://codequest.vercel.app", APP_DATABASE_URL: APP_URL };

  it("вне production необязательна: по умолчанию 0 (X-Forwarded-For не учитывается)", () => {
    expect(parseEnv(envWith()).TRUST_PROXY).toBe(0);
  });

  it("в production обязательна", () => {
    expect(() => parseEnv(envWith(production))).toThrow(/TRUST_PROXY.*production/);
  });

  it("число прокси-хопов 0–10", () => {
    expect(parseEnv(envWith({ ...production, TRUST_PROXY: "1" })).TRUST_PROXY).toBe(1);
    expect(parseEnv(envWith({ TRUST_PROXY: "0" })).TRUST_PROXY).toBe(0);
  });

  it.each(["true", "-1", "1.5", "11"])("отклоняет %s (в том числе true: им клиент подделал бы свой IP)", (value) => {
    expect(() => parseEnv(envWith({ TRUST_PROXY: value }))).toThrow(/TRUST_PROXY/);
  });
});

describe("ANTHROPIC_API_KEY (B8)", () => {
  it("необязательна: не задана или пустая → undefined; заданная сохраняется", () => {
    expect(parseEnv(envWith()).ANTHROPIC_API_KEY).toBeUndefined();
    expect(parseEnv(envWith({ ANTHROPIC_API_KEY: "" })).ANTHROPIC_API_KEY).toBeUndefined();
    expect(parseEnv(envWith({ ANTHROPIC_API_KEY: "  " })).ANTHROPIC_API_KEY).toBeUndefined();
    expect(parseEnv(envWith({ ANTHROPIC_API_KEY: "sk-ant-test" })).ANTHROPIC_API_KEY).toBe("sk-ant-test");
  });
});

describe("ключи бесплатных AI-провайдеров: GROQ_API_KEY, GEMINI_API_KEY, GROQ_MODEL, GEMINI_MODEL", () => {
  it("необязательны: не заданы или пустые → undefined; заданные сохраняются", () => {
    for (const key of ["GROQ_API_KEY", "GEMINI_API_KEY", "GROQ_MODEL", "GEMINI_MODEL"] as const) {
      expect(parseEnv(envWith())[key], key).toBeUndefined();
      expect(parseEnv(envWith({ [key]: " " }))[key], key).toBeUndefined();
      expect(parseEnv(envWith({ [key]: "value-1" }))[key], key).toBe("value-1");
    }
  });
});

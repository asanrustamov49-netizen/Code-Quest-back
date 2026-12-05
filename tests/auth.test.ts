import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApi } from "../src/createApi";
import { startTestApi, TEST_JWT_SECRET, TEST_ORIGIN, testApiConfig, type TestApi } from "./helpers/testApi";

let api: TestApi;

beforeAll(async () => {
  api = await startTestApi();
});

beforeEach(async () => {
  await api.clearUsers();
});

afterAll(async () => {
  await api?.stop();
});

const VALID = { email: "student@codequest.dev", password: "correct-horse-1", name: "Ученик" };

async function register(body: Record<string, unknown> = VALID) {
  return request(api.app).post("/auth/register").send(body);
}

async function registerAndGetToken(body: Record<string, unknown> = VALID): Promise<string> {
  const res = await register(body);
  expect(res.status).toBe(201);
  return res.body.data.token as string;
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

describe("POST /auth/register", () => {
  it("201: токен и пользователь без пароля и его хеша", async () => {
    const res = await register();

    expect(res.status).toBe(201);
    expect(typeof res.body.data.token).toBe("string");
    expect(res.body.data.user).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      email: VALID.email,
      name: VALID.name,
      createdAt: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash|\$2[aby]\$/i);
  });

  it("пароль хранится bcrypt-хешем, а не открытым текстом", async () => {
    await register();

    const { rows } = await api.db.query<{ password_hash: string }>("select password_hash from users");
    expect(rows[0]?.password_hash).toMatch(/^\$2[aby]\$\d{2}\$/);
    expect(rows[0]?.password_hash).not.toContain(VALID.password);
  });

  it("email обрезается и приводится к нижнему регистру, имя обрезается", async () => {
    const res = await register({ ...VALID, email: "  Student@CodeQuest.DEV ", name: "  Ученик  " });

    expect(res.status).toBe(201);
    expect(res.body.data.user.email).toBe("student@codequest.dev");
    expect(res.body.data.user.name).toBe("Ученик");
  });

  it("вместе с пользователем создаются профиль и статистика по умолчанию", async () => {
    const res = await register();
    const userId = res.body.data.user.id as string;

    const profile = await api.db.query("select locale, timezone, daily_goal_xp, avatar from user_profiles where user_id = $1", [userId]);
    const stats = await api.db.query("select xp, level from user_stats where user_id = $1", [userId]);
    expect(profile.rows).toEqual([{ locale: "ru", timezone: "Asia/Bishkek", daily_goal_xp: 30, avatar: null }]);
    expect(stats.rows).toEqual([{ xp: 0, level: 1 }]);
  });

  it("повторный email (в другом регистре) → 409 EMAIL_TAKEN", async () => {
    await register();

    const res = await register({ ...VALID, email: "STUDENT@codequest.dev" });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
    const { rows } = await api.db.query("select count(*)::int n from users");
    expect(rows[0]?.n).toBe(1);
  });

  it.each([
    ["некорректный email", { ...VALID, email: "not-an-email" }, "body.email"],
    ["короткий пароль", { ...VALID, password: "1234567" }, "body.password"],
    ["пустое имя после обрезки", { ...VALID, name: "   " }, "body.name"],
    ["имя длиннее 100 символов", { ...VALID, name: "я".repeat(101) }, "body.name"],
    ["нет поля email", { password: VALID.password, name: VALID.name }, "body.email"],
  ])("%s → 400 VALIDATION_ERROR", async (_case, body, path) => {
    const res = await register(body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ path })]));
  });

  it("пароль длиннее 72 байт (кириллица — 2 байта на символ) → 400, а не молчаливая обрезка bcrypt", async () => {
    const res = await register({ ...VALID, password: "пароль".repeat(7) }); // 42 символа = 84 байта

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ path: "body.password" })]));
  });

  it("пароль ровно 72 байта принимается", async () => {
    const res = await register({ ...VALID, password: "ж".repeat(36) });

    expect(res.status).toBe(201);
  });

  it("сообщения валидации — на русском", async () => {
    const res = await register({ ...VALID, email: "nope" });

    expect(res.body.error.details[0].message).toMatch(/[а-яё]/i);
  });
});

describe("POST /auth/login", () => {
  beforeEach(async () => {
    await register();
  });

  it("200: токен и пользователь; email без учёта регистра", async () => {
    const res = await request(api.app)
      .post("/auth/login")
      .send({ email: " STUDENT@codequest.dev", password: VALID.password });

    expect(res.status).toBe(200);
    expect(typeof res.body.data.token).toBe("string");
    expect(res.body.data.user.email).toBe(VALID.email);
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);
  });

  it("неверный пароль и неизвестный email → одинаковый 401 INVALID_CREDENTIALS", async () => {
    const wrongPassword = await request(api.app).post("/auth/login").send({ email: VALID.email, password: "wrong-password" });
    const unknownEmail = await request(api.app).post("/auth/login").send({ email: "ghost@codequest.dev", password: VALID.password });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(wrongPassword.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("невалидное тело → 400 VALIDATION_ERROR", async () => {
    const res = await request(api.app).post("/auth/login").send({ email: "x" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("токен из login открывает /auth/me", async () => {
    const login = await request(api.app).post("/auth/login").send({ email: VALID.email, password: VALID.password });

    const me = await request(api.app).get("/auth/me").set(bearer(login.body.data.token));
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(VALID.email);
  });
});

describe("GET /auth/me", () => {
  it("200: user, profile, stats в контрактном виде", async () => {
    const token = await registerAndGetToken();

    const res = await request(api.app).get("/auth/me").set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      user: { id: expect.any(String), email: VALID.email, name: VALID.name, createdAt: expect.any(String), role: "student" },
      profile: { avatar: null, locale: "ru", timezone: "Asia/Bishkek", dailyGoalXp: 30 },
      stats: { xp: 0, level: 1, streakCurrent: 0, streakBest: 0, lastActiveDate: null },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);
  });

  it.each([
    ["нет заголовка", undefined],
    ["пустой Bearer", "Bearer "],
    ["другая схема", "Basic dXNlcjpwYXNz"],
    ["мусор вместо токена", "Bearer not.a.jwt"],
  ])("%s → 401 UNAUTHORIZED", async (_case, header) => {
    const req = request(api.app).get("/auth/me");
    if (header !== undefined) req.set("Authorization", header);

    const res = await req;

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("токен, подписанный другим секретом → 401", async () => {
    const token = await registerAndGetToken();
    const { sub } = jwt.decode(token) as { sub: string };
    const forged = jwt.sign({}, "another-secret-0123456789abcdef-0123456789", { subject: sub, expiresIn: "1h" });

    const res = await request(api.app).get("/auth/me").set(bearer(forged));

    expect(res.status).toBe(401);
  });

  it("просроченный токен → 401", async () => {
    const token = await registerAndGetToken();
    const { sub } = jwt.decode(token) as { sub: string };
    const expired = jwt.sign({ exp: Math.floor(Date.now() / 1000) - 60 }, TEST_JWT_SECRET, { subject: sub });

    const res = await request(api.app).get("/auth/me").set(bearer(expired));

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("токен с alg=none → 401", async () => {
    const token = await registerAndGetToken();
    const { sub } = jwt.decode(token) as { sub: string };
    const unsigned = jwt.sign({ sub }, "", { algorithm: "none" });

    const res = await request(api.app).get("/auth/me").set(bearer(unsigned));

    expect(res.status).toBe(401);
  });

  it("токен удалённого пользователя → 401", async () => {
    const token = await registerAndGetToken();
    await api.clearUsers();

    const res = await request(api.app).get("/auth/me").set(bearer(token));

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("токен с не-uuid subject → 401, а не 500", async () => {
    const weird = jwt.sign({}, TEST_JWT_SECRET, { subject: "not-a-uuid", expiresIn: "1h" });

    const res = await request(api.app).get("/auth/me").set(bearer(weird));

    expect(res.status).toBe(401);
  });
});

describe("PATCH /auth/me", () => {
  let token: string;

  beforeEach(async () => {
    token = await registerAndGetToken();
  });

  it("обновляет имя, аватар, часовой пояс и дневную цель; возвращает как GET /auth/me", async () => {
    const res = await request(api.app)
      .patch("/auth/me")
      .set(bearer(token))
      .send({ name: " Новое имя ", avatar: "robot", timezone: "Europe/Moscow", dailyGoalXp: 50, extra: "ignored" });

    expect(res.status).toBe(200);
    expect(res.body.data.user.name).toBe("Новое имя");
    expect(res.body.data.profile).toEqual({ avatar: "robot", locale: "ru", timezone: "Europe/Moscow", dailyGoalXp: 50 });

    const me = await request(api.app).get("/auth/me").set(bearer(token));
    expect(me.body.data).toEqual(res.body.data);
  });

  it("принимает UTC как часовой пояс", async () => {
    const res = await request(api.app).patch("/auth/me").set(bearer(token)).send({ timezone: "UTC" });

    expect(res.status).toBe(200);
    expect(res.body.data.profile.timezone).toBe("UTC");
  });

  it("частичное обновление не трогает остальные поля; avatar: null убирает аватар", async () => {
    await request(api.app).patch("/auth/me").set(bearer(token)).send({ avatar: "cat", dailyGoalXp: 40 });

    const res = await request(api.app).patch("/auth/me").set(bearer(token)).send({ avatar: null });

    expect(res.status).toBe(200);
    expect(res.body.data.profile).toMatchObject({ avatar: null, dailyGoalXp: 40, timezone: "Asia/Bishkek" });
    expect(res.body.data.user.name).toBe(VALID.name);
  });

  it("обновляет updated_at профиля", async () => {
    await api.db.query("update user_profiles set updated_at = now() - interval '1 day'");

    await request(api.app).patch("/auth/me").set(bearer(token)).send({ dailyGoalXp: 60 });

    const { rows } = await api.db.query<{ fresh: boolean }>(
      "select updated_at > now() - interval '1 minute' as fresh from user_profiles",
    );
    expect(rows[0]?.fresh).toBe(true);
  });

  it.each([
    ["пустое тело", {}, "body"],
    ["несуществующий часовой пояс", { timezone: "Mars/Olympus" }, "body.timezone"],
    ["смещение вместо IANA-имени", { timezone: "+05:00" }, "body.timezone"],
    ["IANA-имя в другом регистре", { timezone: "europe/moscow" }, "body.timezone"],
    ["dailyGoalXp = 0", { dailyGoalXp: 0 }, "body.dailyGoalXp"],
    ["dailyGoalXp > 1000", { dailyGoalXp: 1001 }, "body.dailyGoalXp"],
    ["dailyGoalXp дробное", { dailyGoalXp: 10.5 }, "body.dailyGoalXp"],
    ["аватар длиннее 200 символов", { avatar: "a".repeat(201) }, "body.avatar"],
    ["пустое имя", { name: " " }, "body.name"],
  ])("%s → 400 VALIDATION_ERROR", async (_case, body, path) => {
    const res = await request(api.app).patch("/auth/me").set(bearer(token)).send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ path })]));
  });

  it("без токена → 401", async () => {
    const res = await request(api.app).patch("/auth/me").send({ name: "X" });

    expect(res.status).toBe(401);
  });
});

describe("rate limit на /auth/register и /auth/login", () => {
  it("после лимита → 429 RATE_LIMITED с Retry-After и CORS-заголовком; счётчик общий на оба маршрута", async () => {
    const limited = createApi(testApiConfig(api.db, { rateLimit: { authPerMinute: 3 } }));
    const login = () =>
      request(limited).post("/auth/login").set("Origin", TEST_ORIGIN).send({ email: "a@b.dev", password: "whatever-1" });

    await login();
    await login();
    await request(limited).post("/auth/register").set("Origin", TEST_ORIGIN).send({});
    const res = await login();

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect(res.headers["access-control-allow-origin"]).toBe(TEST_ORIGIN);
  });

  it("/auth/me под лимит не попадает", async () => {
    const limited = createApi(testApiConfig(api.db, { rateLimit: { authPerMinute: 1 } }));
    const token = await registerAndGetToken();

    for (let i = 0; i < 3; i++) {
      const res = await request(limited).get("/auth/me").set(bearer(token));
      expect(res.status).toBe(200);
    }
  });
});

describe("rate limit за прокси (trust proxy, B10)", () => {
  const login = (app: ReturnType<typeof createApi>, ip: string) =>
    request(app).post("/auth/login").set("X-Forwarded-For", ip).send({ email: "a@b.dev", password: "whatever-1" });

  it("trustProxy = 1: у разных клиентов за прокси — разные счётчики", async () => {
    const app = createApi(testApiConfig(api.db, { rateLimit: { authPerMinute: 1 }, trustProxy: 1 }));

    expect((await login(app, "203.0.113.1")).status).not.toBe(429);
    expect((await login(app, "203.0.113.2")).status).not.toBe(429);
    expect((await login(app, "203.0.113.1")).status).toBe(429);
  });

  it("без trustProxy X-Forwarded-For не учитывается: подменой заголовка лимит не обойти", async () => {
    const app = createApi(testApiConfig(api.db, { rateLimit: { authPerMinute: 1 } }));

    expect((await login(app, "203.0.113.1")).status).not.toBe(429);
    expect((await login(app, "203.0.113.2")).status).toBe(429);
  });
});

describe("CORS вместе с авторизацией", () => {
  const FOREIGN = "https://evil.example.com";

  it("preflight OPTIONS /auth/login (POST, content-type) → 204", async () => {
    const res = await request(api.app)
      .options("/auth/login")
      .set("Origin", TEST_ORIGIN)
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type");

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(TEST_ORIGIN);
    expect(res.headers["access-control-allow-methods"]).toMatch(/POST/);
    expect(res.headers["access-control-allow-headers"]).toMatch(/Content-Type/i);
  });

  it("preflight OPTIONS /auth/me с authorization → 204, Authorization разрешён", async () => {
    const res = await request(api.app)
      .options("/auth/me")
      .set("Origin", TEST_ORIGIN)
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "authorization");

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-headers"]).toMatch(/Authorization/i);
  });

  it("GET /auth/me с разрешённым Origin и валидным Bearer → 200 + Access-Control-Allow-Origin", async () => {
    const token = await registerAndGetToken();

    const res = await request(api.app).get("/auth/me").set("Origin", TEST_ORIGIN).set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(TEST_ORIGIN);
  });

  it("ошибки 401 и 409 несут CORS-заголовок для разрешённого origin", async () => {
    await register();
    const unauthorized = await request(api.app).get("/auth/me").set("Origin", TEST_ORIGIN);
    const taken = await request(api.app).post("/auth/register").set("Origin", TEST_ORIGIN).send(VALID);

    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers["access-control-allow-origin"]).toBe(TEST_ORIGIN);
    expect(taken.status).toBe(409);
    expect(taken.headers["access-control-allow-origin"]).toBe(TEST_ORIGIN);
  });

  it("чужой Origin на /auth/* → без Access-Control-Allow-Origin", async () => {
    const res = await request(api.app).post("/auth/register").set("Origin", FOREIGN).send(VALID);

    expect(res.status).toBe(201); // запрос обработан, браузер сам не отдаст ответ чужому сайту
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("ни один ответ /auth/* не ставит cookies и не разрешает credentials", async () => {
    const responses = [
      await request(api.app).post("/auth/register").set("Origin", TEST_ORIGIN).send(VALID),
      await request(api.app).post("/auth/login").set("Origin", TEST_ORIGIN).send({ email: VALID.email, password: VALID.password }),
      await request(api.app).get("/auth/me").set("Origin", TEST_ORIGIN),
    ];

    expect(responses.map((res) => res.status)).toEqual([201, 200, 401]);
    for (const res of responses) {
      expect(res.headers["set-cookie"]).toBeUndefined();
      expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
    }
  });
});

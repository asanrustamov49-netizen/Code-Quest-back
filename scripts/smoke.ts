/**
 * Smoke-проверка развёрнутого API (B10): основной путь ученика по HTTP.
 *
 *   npm run smoke -- https://codequest-api.onrender.com [https://codequest.vercel.app] [--require-ai]
 *
 * Второй аргумент (необязательно) — origin фронтенда: проверяется CORS preflight для него
 * и для чужого origin. `--require-ai` — шаг наставника падает, если ответ не от Claude API
 * (офлайн-режим): так проверяется, что ANTHROPIC_API_KEY на сервере задан и работает. Скрипт создаёт пользователя `smoke-<время>@codequest.dev` — API не
 * умеет удалять пользователей, поэтому после проверки его можно удалить SQL-запросом владельцем БД:
 *   delete from users where email like 'smoke-%@codequest.dev';
 * Нужен засеянный курс (`npm run seed`): эталонное решение берётся из `seeds/course-js.ts`.
 */
import { javascriptCourse } from "../seeds/course-js";

export type SmokeStep = { name: string; ok: boolean; detail: string };

type Json = { data?: any; error?: { code: string; message: string } };

const FOREIGN_ORIGIN = "https://example.com";

export type SmokeOptions = {
  /** Наставник должен отвечать через Claude API (`source: "ai"`), а не в офлайн-режиме. */
  requireAi?: boolean;
};

export async function runSmoke(baseUrl: string, frontendOrigin?: string, options: SmokeOptions = {}): Promise<SmokeStep[]> {
  const base = baseUrl.replace(/\/+$/, "");
  const steps: SmokeStep[] = [];
  let token = "";

  async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: Json }> {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, json: text ? (JSON.parse(text) as Json) : {} };
  }

  async function step(name: string, fn: () => Promise<string>): Promise<boolean> {
    try {
      steps.push({ name, ok: true, detail: await fn() });
      return true;
    } catch (error) {
      steps.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }

  function expectStatus(res: { status: number; json: Json }, status: number): void {
    if (res.status !== status) {
      throw new Error(`ожидался ${status}, получен ${res.status}${res.json.error ? ` ${res.json.error.code}: ${res.json.error.message}` : ""}`);
    }
  }

  await step("GET /health", async () => {
    const res = await call("GET", "/health");
    expectStatus(res, 200);
    return res.json.data?.status;
  });

  if (frontendOrigin) {
    await step(`CORS preflight для ${frontendOrigin}`, async () => {
      const allowed = await preflight(base, frontendOrigin);
      if (allowed !== frontendOrigin) throw new Error(`Access-Control-Allow-Origin: ${allowed ?? "нет"}`);
      const foreign = await preflight(base, FOREIGN_ORIGIN);
      if (foreign !== null) throw new Error(`чужой origin тоже разрешён: ${foreign}`);
      return "свой origin разрешён, чужой — нет";
    });
  }

  const email = `smoke-${Date.now()}@codequest.dev`;
  const password = `smoke-${Date.now()}`;
  const registered = await step("POST /auth/register", async () => {
    const res = await call("POST", "/auth/register", { email, password, name: "Smoke" });
    expectStatus(res, 201);
    return email;
  });
  if (!registered) return steps;

  const loggedIn = await step("POST /auth/login", async () => {
    const res = await call("POST", "/auth/login", { email, password });
    expectStatus(res, 200);
    token = res.json.data.token;
    return "токен получен";
  });
  if (!loggedIn) return steps;

  let lessonId = 0;
  await step("GET /courses → курс → первый урок", async () => {
    const list = await call("GET", "/courses");
    expectStatus(list, 200);
    const course = list.json.data[0];
    if (!course) throw new Error("нет опубликованных курсов — выполните npm run seed");
    const detail = await call("GET", `/courses/${course.id}`);
    expectStatus(detail, 200);
    lessonId = detail.json.data.modules[0].lessons[0].id;
    return `«${course.title}», урок ${lessonId}`;
  });

  await step("GET /lessons/:id → submit кода → passed", async () => {
    const lesson = await call("GET", `/lessons/${lessonId}`);
    expectStatus(lesson, 200);
    const exercise = lesson.json.data.exercises.find((e: { type: string }) => e.type === "code");
    if (!exercise) throw new Error("в первом уроке нет задания с кодом");
    const seed = javascriptCourse.modules.flatMap((m) => m.lessons.flatMap((l) => l.exercises)).find((e) => e.slug === exercise.slug);
    if (!seed || seed.type !== "code") throw new Error(`задание ${exercise.slug} не найдено в seeds/course-js.ts`);
    const res = await call("POST", `/exercises/${exercise.id}/submit`, { answer: { code: seed.answer.solution } });
    expectStatus(res, 200);
    if (res.json.data.status !== "passed") throw new Error(`status ${res.json.data.status}: ${res.json.data.feedback}`);
    return `${exercise.slug}: XP +${res.json.data.xpAwarded}`;
  });

  await step("GET /stats", async () => {
    const res = await call("GET", "/stats");
    expectStatus(res, 200);
    if (!(res.json.data.xp > 0)) throw new Error(`XP ${res.json.data.xp} после верного решения`);
    return `XP ${res.json.data.xp}, уровень ${res.json.data.level}, серия ${res.json.data.streakCurrent}`;
  });

  await step("GET /progress, /achievements, /projects, /arena", async () => {
    const counts: string[] = [];
    for (const path of ["/progress", "/achievements", "/projects", "/arena"]) {
      const res = await call("GET", path);
      expectStatus(res, 200);
      counts.push(Array.isArray(res.json.data) ? `${path}: ${res.json.data.length}` : `${path}: ok`);
    }
    return counts.join(", ");
  });

  await step("POST /mentor/hint, /mentor/chat", async () => {
    const lesson = await call("GET", `/lessons/${lessonId}`);
    const hint = await call("POST", "/mentor/hint", { exerciseId: lesson.json.data.exercises[0].id });
    expectStatus(hint, 200);
    const chat = await call("POST", "/mentor/chat", { message: "Что такое переменная?", lessonId });
    expectStatus(chat, 200);
    const sources = [hint.json.data.source, chat.json.data.source];
    if (options.requireAi && sources.some((s) => s !== "ai")) {
      throw new Error(`наставник в офлайн-режиме (source: ${sources.join(", ")}) — проверьте ANTHROPIC_API_KEY на сервере и логи «AI Mentor»`);
    }
    return `hint source: ${sources[0]}, уровень ${hint.json.data.level}; chat source: ${sources[1]}`;
  });

  return steps;
}

async function preflight(base: string, origin: string): Promise<string | null> {
  const res = await fetch(`${base}/auth/login`, {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "content-type" },
  });
  return res.headers.get("access-control-allow-origin");
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const requireAi = args.includes("--require-ai");
  const [url = process.env.SMOKE_URL, origin] = args.filter((a) => a !== "--require-ai");
  if (!url) {
    console.error("Укажите адрес API: npm run smoke -- https://<api> [https://<frontend>] [--require-ai]");
    process.exit(2);
  }
  runSmoke(url, origin, { requireAi }).then(
    (steps) => {
      for (const s of steps) console.log(`${s.ok ? "✓" : "✗"} ${s.name} — ${s.detail}`);
      process.exit(steps.every((s) => s.ok) ? 0 : 1);
    },
    (error: unknown) => {
      console.error("✗ smoke не выполнен:", error instanceof Error ? error.message : error);
      process.exit(1);
    },
  );
}

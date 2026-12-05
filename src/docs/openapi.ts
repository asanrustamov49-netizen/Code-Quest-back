/**
 * OpenAPI 3.1 — машиночитаемая копия контракта docs/API.md (там — подробные правила и примеры).
 * Отдаётся как `GET /docs/openapi.json`, Swagger UI — `GET /docs`. Меняется вместе с API.md:
 * тест tests/openapi.test.ts сверяет, что каждый маршрут из спецификации существует в API.
 */

type Schema = Record<string, unknown>;

const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const str: Schema = { type: "string" };
const int: Schema = { type: "integer" };
const bool: Schema = { type: "boolean" };
const nullable = (s: Schema): Schema => ({ anyOf: [s, { type: "null" }] });
const arr = (items: Schema): Schema => ({ type: "array", items });
const obj = (properties: Record<string, Schema>, optional: string[] = []): Schema => ({
  type: "object",
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
});
const data = (s: Schema): Schema => obj({ data: s });

const err = (description: string) => ({ description, content: { "application/json": { schema: ref("Error") } } });
const ok = (s: Schema, description = "Успех") => ({ description, content: { "application/json": { schema: data(s) } } });
const body = (s: Schema) => ({ required: true, content: { "application/json": { schema: s } } });
const idParam = (what: string) => ({ name: "id", in: "path", required: true, description: `id ${what}`, schema: { type: "integer", minimum: 1 } });

const E400 = err("VALIDATION_ERROR / INVALID_JSON");
const E401 = err("UNAUTHORIZED — нет или неверный токен");
const E403 = (codes: string) => err(`403 — ${codes}`);
const E404 = err("NOT_FOUND");
const secured = { security: [{ bearer: [] }] };

function op(tag: string, summary: string, responses: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { tags: [tag], summary, ...extra, responses };
}

const reward = { xpAwarded: int, levelUp: bool, newAchievements: arr(ref("EarnedAchievement")) };
const submitStatus: Schema = { type: "string", enum: ["passed", "failed", "error", "timeout"] };

export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "CodeQuest API",
    version: "1.0.0",
    description: [
      "REST API игровой платформы CodeQuest — общий для web (Next.js) и mobile (Flutter).",
      "",
      "- **Формат:** успех `{ data, meta? }`, ошибка `{ error: { code, message, details? } }`. Клиент опирается на `error.code`, `message` можно показывать пользователю.",
      "- **Авторизация:** `POST /auth/login` → `token`; дальше заголовок `Authorization: Bearer <token>` (JWT, 7 дней). 🔒 — нужен токен. В Swagger UI — кнопка **Authorize**.",
      "- **Язык ответов:** заголовок `Accept-Language: ky | ru | en` (по умолчанию ru) — тексты контента и ошибок.",
      "- **Лимиты:** вход и регистрация — 10/мин с IP, наставник — 20/мин на пользователя (`429 RATE_LIMITED`).",
      "- Подробные правила (XP, уровни, серия, проверка кода, наставник) — `docs/API.md` в репозитории backend.",
    ].join("\n"),
  },
  servers: [{ url: "/", description: "Этот сервер" }],
  tags: [
    { name: "Health" }, { name: "Auth" }, { name: "Courses" }, { name: "Lessons" }, { name: "Progress" },
    { name: "Gamification" }, { name: "Mentor" }, { name: "Projects" }, { name: "Arena" }, { name: "Admin" },
  ],
  components: {
    securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    schemas: {
      Error: obj({
        error: obj(
          { code: { type: "string", examples: ["VALIDATION_ERROR"] }, message: str, details: arr(obj({ path: str, message: str })) },
          ["details"],
        ),
      }),
      User: obj({ id: { type: "string", format: "uuid" }, email: str, name: str, createdAt: { type: "string", format: "date-time" } }),
      Profile: obj({ avatar: nullable(str), locale: { type: "string", enum: ["ky", "ru", "en"] }, timezone: str, dailyGoalXp: int }),
      Stats: obj({ xp: int, level: int, streakCurrent: int, streakBest: int, lastActiveDate: nullable({ type: "string", format: "date" }) }),
      AuthResult: obj({ token: str, user: ref("User") }),
      Me: obj({
        user: { allOf: [ref("User"), obj({ role: { type: "string", enum: ["student", "admin"] } })] },
        profile: ref("Profile"),
        stats: ref("Stats"),
      }),
      CourseSummary: obj({
        id: int, slug: str, title: str, description: str, language: str,
        level: { type: "string", enum: ["beginner", "intermediate", "advanced"] },
        lessonsCount: int, completedLessons: int, progressPercent: int,
      }),
      CourseLesson: obj({ id: int, slug: str, title: str, position: int, xpReward: int, status: { type: "string", enum: ["completed", "current", "locked"] } }),
      CourseModule: obj({ id: int, slug: str, title: str, description: str, position: int, lessons: arr(ref("CourseLesson")) }),
      CourseDetail: { allOf: [ref("CourseSummary"), obj({ modules: arr(ref("CourseModule")) })] },
      ExerciseTest: obj({ name: str, call: str, expected: {} }),
      Exercise: obj({
        id: int, lessonId: nullable(int), slug: str,
        type: { type: "string", enum: ["choice", "concept", "fill_blank", "predict_output", "code", "fix_bug"] },
        position: int, xpReward: int, prompt: str, starterCode: nullable(str),
        choices: nullable(arr(str)), tests: nullable(arr(ref("ExerciseTest"))),
      }),
      Lesson: obj({
        id: int, courseId: int, moduleId: int, slug: str, title: str, position: int, xpReward: int,
        status: { type: "string", enum: ["completed", "current"] }, contentMd: { type: "string", description: "Markdown теории" },
        exercises: arr({ allOf: [ref("Exercise"), obj({ solved: bool })] }),
      }),
      Answer: {
        description: "Форма зависит от типа задания: choice/concept — { index }, fill_blank — { values }, predict_output — { output }, code/fix_bug — { code }",
        oneOf: [obj({ index: int }), obj({ values: arr(str) }), obj({ output: str }), obj({ code: str })],
      },
      EarnedAchievement: obj({ code: str, title: str, description: str, icon: str }),
      TestResult: obj({ name: str, passed: bool, hidden: bool, expected: {}, actual: {}, error: str }, ["expected", "actual", "error"]),
      SubmitResult: obj(
        { status: submitStatus, passed: bool, feedback: str, lessonCompleted: bool, tests: arr(ref("TestResult")), output: str, ...reward },
        ["tests", "output"],
      ),
      Progress: obj({ courseId: int, percent: int, completedLessons: arr(int), lastLessonId: nullable(int), nextLessonId: nullable(int) }),
      LessonCompleteResult: obj({ lessonId: int, status: { type: "string", const: "completed" }, nextLessonId: nullable(int), ...reward }),
      GameStats: obj({ xp: int, level: int, xpToNextLevel: int, streakCurrent: int, streakBest: int, todayXp: int, dailyGoalXp: int }),
      Achievement: obj({ code: str, title: str, description: str, icon: str, earned: bool, earnedAt: nullable({ type: "string", format: "date-time" }) }),
      MentorSource: { type: "string", enum: ["ai", "fallback"], description: "fallback — офлайн-режим без AI" },
      ChatTurn: obj({ role: { type: "string", enum: ["user", "assistant"] }, content: str }),
      Project: obj({
        id: int, slug: str, title: str, description: str, level: str, xpReward: int, position: int,
        requiredModule: nullable(obj({ id: int, title: str })),
        status: { type: "string", enum: ["locked", "available", "in_progress", "completed"] },
        completedAt: nullable({ type: "string", format: "date-time" }),
      }),
      ProjectDetail: {
        allOf: [ref("Project"), obj({ checklist: arr(obj({ text: str, done: bool })), starterCode: str, tests: arr(ref("ExerciseTest")), submittedCode: nullable(str) })],
      },
      ProjectCompleteResult: obj({ status: submitStatus, passed: bool, feedback: str, tests: arr(ref("TestResult")), output: str, projectCompleted: bool, ...reward }),
      ArenaTask: { allOf: [ref("Exercise"), obj({ solved: bool, attempts: int, reviewAvailable: bool })] },
      ArenaReview: obj({ exerciseId: int, solution: str, explanation: str, tests: arr(obj({ name: str, call: str, expected: {}, hidden: bool })) }),
      AdminCourse: obj({ id: int, slug: str, title: str, level: str, status: { type: "string", enum: ["draft", "published"] }, modules: int, lessons: int }),
    },
  },
  paths: {
    "/health": { get: op("Health", "Проверка API и БД", { 200: ok(obj({ status: { type: "string", const: "ok" } })), 503: err("SERVICE_UNAVAILABLE — БД не отвечает") }) },

    "/auth/register": {
      post: op("Auth", "Регистрация", { 201: ok(ref("AuthResult"), "Создан"), 400: E400, 409: err("EMAIL_TAKEN"), 429: err("RATE_LIMITED") }, {
        requestBody: body(obj({ email: { type: "string", format: "email" }, password: { type: "string", minLength: 8, description: "до 72 байт UTF-8" }, name: { type: "string", minLength: 1, maxLength: 100 } })),
      }),
    },
    "/auth/login": {
      post: op("Auth", "Вход", { 200: ok(ref("AuthResult")), 400: E400, 401: err("INVALID_CREDENTIALS"), 429: err("RATE_LIMITED") }, {
        requestBody: body(obj({ email: { type: "string", format: "email" }, password: str })),
      }),
    },
    "/auth/me": {
      get: op("Auth", "Профиль, статистика и роль текущего пользователя 🔒", { 200: ok(ref("Me")), 401: E401 }, secured),
      patch: op("Auth", "Изменить профиль 🔒 (хотя бы одно поле)", { 200: ok(ref("Me")), 400: E400, 401: E401 }, {
        ...secured,
        requestBody: body(obj(
          { name: str, avatar: nullable({ type: "string", maxLength: 200 }), timezone: { type: "string", examples: ["Asia/Bishkek"] }, dailyGoalXp: { type: "integer", minimum: 5, maximum: 1000 }, locale: { type: "string", enum: ["ky", "ru", "en"] } },
          ["name", "avatar", "timezone", "dailyGoalXp", "locale"],
        )),
      }),
    },

    "/courses": { get: op("Courses", "Опубликованные курсы с прогрессом 🔒", { 200: ok(arr(ref("CourseSummary"))), 401: E401 }, secured) },
    "/courses/{id}": { get: op("Courses", "Карта курса: модули и уроки со статусами 🔒", { 200: ok(ref("CourseDetail")), 400: E400, 401: E401, 404: E404 }, { ...secured, parameters: [idParam("курса")] }) },

    "/lessons/{id}": { get: op("Lessons", "Урок: теория и задания 🔒", { 200: ok(ref("Lesson")), 401: E401, 403: E403("LESSON_LOCKED"), 404: E404 }, { ...secured, parameters: [idParam("урока")] }) },
    "/exercises/{id}": { get: op("Lessons", "Задание (без ответа) 🔒", { 200: ok(ref("Exercise")), 401: E401, 403: E403("LESSON_LOCKED"), 404: E404 }, { ...secured, parameters: [idParam("задания")] }) },
    "/exercises/{id}/submit": {
      post: op("Lessons", "Проверить ответ или код 🔒 (неверный ответ — тоже 200 с passed: false)", {
        200: ok(ref("SubmitResult")), 400: E400, 401: E401, 403: E403("LESSON_LOCKED"), 404: E404, 503: err("SANDBOX_BUSY"),
      }, { ...secured, parameters: [idParam("задания")], requestBody: body(obj({ answer: ref("Answer") })) }),
    },
    "/exercises/{id}/review": {
      get: op("Arena", "Разбор задачи Arena (после решения или 3 попыток) 🔒", { 200: ok(ref("ArenaReview")), 401: E401, 403: E403("REVIEW_LOCKED"), 404: E404 }, { ...secured, parameters: [idParam("задачи Arena")] }),
    },

    "/progress": {
      get: op("Progress", "Прогресс по курсу 🔒", { 200: ok(ref("Progress")), 400: E400, 401: E401, 404: E404 }, {
        ...secured, parameters: [{ name: "courseId", in: "query", required: false, description: "по умолчанию — первый опубликованный", schema: { type: "integer", minimum: 1 } }],
      }),
    },
    "/progress/lesson-complete": {
      post: op("Progress", "Завершить урок без заданий 🔒", { 200: ok(ref("LessonCompleteResult")), 400: E400, 401: E401, 403: E403("LESSON_LOCKED"), 404: E404, 409: err("LESSON_HAS_EXERCISES") }, {
        ...secured, requestBody: body(obj({ lessonId: { type: "integer", minimum: 1 } })),
      }),
    },

    "/stats": { get: op("Gamification", "XP, уровень, серия, дневная цель 🔒", { 200: ok(ref("GameStats")), 401: E401 }, secured) },
    "/achievements": { get: op("Gamification", "Каталог достижений с отметкой полученных 🔒", { 200: ok(arr(ref("Achievement"))), 401: E401 }, secured) },

    "/mentor/hint": {
      post: op("Mentor", "Подсказка к заданию (уровни 1–3) 🔒", { 200: ok(obj({ hint: str, level: { type: "integer", enum: [1, 2, 3] }, source: ref("MentorSource"), disclaimer: str })), 400: E400, 401: E401, 403: E403("MENTOR_DISABLED (задача Arena), LESSON_LOCKED"), 404: E404, 429: err("RATE_LIMITED") }, {
        ...secured, requestBody: body(obj({ exerciseId: int, code: { type: "string", maxLength: 20000 }, error: { type: "string", maxLength: 2000 } }, ["code", "error"])),
      }),
    },
    "/mentor/explain": {
      post: op("Mentor", "Объяснить тему или код 🔒 (нужно хотя бы одно поле)", { 200: ok(obj({ explanation: str, source: ref("MentorSource"), disclaimer: str })), 400: E400, 401: E401, 429: err("RATE_LIMITED") }, {
        ...secured, requestBody: body(obj({ lessonId: int, topic: { type: "string", maxLength: 500 }, code: { type: "string", maxLength: 20000 } }, ["lessonId", "topic", "code"])),
      }),
    },
    "/mentor/chat": {
      post: op("Mentor", "Вопрос наставнику с историей (до 10 реплик, сервер её не хранит) 🔒", { 200: ok(obj({ reply: str, source: ref("MentorSource"), disclaimer: str })), 400: E400, 401: E401, 403: E403("MENTOR_DISABLED"), 404: E404, 429: err("RATE_LIMITED") }, {
        ...secured,
        requestBody: body(obj(
          { message: { type: "string", maxLength: 2000 }, history: { ...arr(ref("ChatTurn")), maxItems: 10, description: "чередование user/assistant, последняя — assistant" }, exerciseId: int, lessonId: int, code: str },
          ["history", "exerciseId", "lessonId", "code"],
        )),
      }),
    },

    "/projects": { get: op("Projects", "Мини-проекты со статусами 🔒", { 200: ok(arr(ref("Project"))), 401: E401 }, secured) },
    "/projects/{id}": { get: op("Projects", "Проект: чек-лист, стартовый код, тесты 🔒", { 200: ok(ref("ProjectDetail")), 401: E401, 404: E404 }, { ...secured, parameters: [idParam("проекта")] }) },
    "/projects/{id}/checklist": {
      patch: op("Projects", "Сохранить отметки чек-листа 🔒", { 200: ok(ref("ProjectDetail")), 400: E400, 401: E401, 403: E403("PROJECT_LOCKED"), 404: E404 }, {
        ...secured, parameters: [idParam("проекта")], requestBody: body(obj({ done: { ...arr(bool), maxItems: 50 } })),
      }),
    },
    "/projects/{id}/complete": {
      post: op("Projects", "Сдать код проекта (тесты в песочнице) 🔒", { 200: ok(ref("ProjectCompleteResult")), 400: E400, 401: E401, 403: E403("PROJECT_LOCKED"), 404: E404, 503: err("SANDBOX_BUSY") }, {
        ...secured, parameters: [idParam("проекта")], requestBody: body(obj({ code: { type: "string", minLength: 1, maxLength: 20000 } })),
      }),
    },

    "/arena": { get: op("Arena", "Задачи Code Arena (решаются через /exercises/{id}/submit) 🔒", { 200: ok(arr(ref("ArenaTask"))), 401: E401 }, secured) },

    "/admin/overview": { get: op("Admin", "Сводка платформы (роль admin) 🔒", { 200: ok(obj({ users: obj({ total: int, admins: int, newLast7Days: int, activeToday: int }), courses: obj({ total: int, published: int, drafts: int }), lessons: int, submissions: int })), 401: E401, 403: E403("FORBIDDEN") }, secured) },
    "/admin/users": {
      get: op("Admin", "Пользователи, новые первыми (роль admin) 🔒", {
        200: { description: "Успех", content: { "application/json": { schema: obj({ data: arr(obj({ id: str, email: str, name: str, role: str, createdAt: str, xp: int, level: int, lastActiveDate: nullable(str) })), meta: obj({ total: int, limit: int, offset: int }) }) } } },
        400: E400, 401: E401, 403: E403("FORBIDDEN"),
      }, {
        ...secured,
        parameters: [
          { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
          { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
        ],
      }),
    },
    "/admin/courses": { get: op("Admin", "Все курсы, включая черновики (роль admin) 🔒", { 200: ok(arr(ref("AdminCourse"))), 401: E401, 403: E403("FORBIDDEN") }, secured) },
    "/admin/courses/{id}": {
      patch: op("Admin", "Опубликовать / снять с публикации (роль admin) 🔒", { 200: ok(ref("AdminCourse")), 400: E400, 401: E401, 403: E403("FORBIDDEN"), 404: E404 }, {
        ...secured, parameters: [idParam("курса")], requestBody: body(obj({ published: bool })),
      }),
    },
  },
} as const;

# AGENTS.md — CodeQuest API (backend)

Правила разработки в этом репозитории.
CodeQuest — игровая платформа для изучения программирования (хакатон). План до демо: [docs/PLAN.md](docs/PLAN.md).

Это **отдельный репозиторий backend**. Frontend (Next.js, Vercel) и mobile (Flutter) живут в своих репозиториях и общаются с API только по REST. Контракт для них — [docs/API.md](docs/API.md): любое изменение эндпоинта сначала фиксируется там.

**Выполнено:** B0 (каркас), B1 (БД, миграции, seed, CORS), исправления по аудиту B1 (B1.1, B1.2), B2 (авторизация) и B2.1 (роль приложения `codequest_app` и RLS-политики, миграция 003; применено на Supabase), B3 (курсы и карта прогресса, миграция 004), B4 (уроки и задания без кода, миграция 005), B5 (прогресс, миграция 006), B6 (песочница для кода, миграция 007), B7 (XP, уровни, серия, достижения, миграция 008), B8 (AI-наставник, миграция 009), B9 (мини-проекты и Code Arena, миграция 010), код B10 (helmet, `TRUST_PROXY`, `engines`, smoke-скрипт, `render.yaml`), после B10 — `solved` в уроке, чат и офлайн-режим наставника, B11 (три языка ky/ru/en, миграция 011; на Supabase не применена), MVP админки (роль admin, `/admin/*`, миграция 012; на Supabase не применена). На Supabase применены 001–010 и seed. Осталось — сервис на Render и ключ Claude API.

Полное техническое задание продукта — [docs/PROJECT_SPEC.md](docs/PROJECT_SPEC.md).

## Перед реализацией новой функции
- **Сверься с [docs/PROJECT_SPEC.md](docs/PROJECT_SPEC.md)** (что требует ТЗ, включая пункты «требует уточнения») **и с [docs/PLAN.md](docs/PLAN.md)** (порядок, объём задачи, уже принятые решения). Новый или изменённый эндпоинт — сначала в [docs/API.md](docs/API.md).
- Если ТЗ, PLAN и API.md противоречат друг другу или функции нет ни в одном из них — сначала сообщи о противоречии, не придумывай поведение.
- `docs/PROJECT_SPEC.md` — одинаковая копия в backend и frontend. Менять только вместе, в обоих репозиториях.

## Язык
Общение и документация — на русском. Идентификаторы в коде — на английском.
Ответы API — на языке запроса (`ky`, `ru`, `en`; B11): новое сообщение для пользователя пишется сразу на трёх языках в `src/i18n/messages.ts`, новый текст контента — в seed-файле (русский) и в `seeds/i18n/{ky,en}/`.

## Стек

**Установлено и используется:**

| Пакет | Версия | Зачем |
|---|---|---|
| express | 5.3 | HTTP-сервер |
| zod | 4.6 | проверка env и входных данных |
| pg | 8.23 | драйвер PostgreSQL, пул соединений (`plugins/db.ts`) |
| cors | 2.8 | CORS-middleware (`middlewares/cors.ts`) |
| node-pg-migrate | 9.0 | SQL-миграции (`npm run migrate`) |
| typescript | 7.0 | проверка типов и сборка (`tsc`) |
| tsx | 4.23 | запуск TS без сборки: `npm run dev`, `npm run seed` |
| vitest | 4.1 | тесты |
| supertest | 7.3 | HTTP-запросы к приложению в тестах |
| @electric-sql/pglite + pglite-socket | 0.6 / 0.3 | PostgreSQL (WASM) для интеграционных тестов без установленного сервера |
| jsonwebtoken | 9.0 | JWT HS256 (`plugins/jwt.ts`) |
| bcryptjs | 3.0 | хеш паролей (`plugins/password.ts`) |
| express-rate-limit | 8.7 | лимит на `/auth/register` + `/auth/login` и `/mentor/*` (`middlewares/rateLimit.ts`) |
| @anthropic-ai/sdk | 1.16 | Claude API для AI-наставника (`plugins/ai.ts`) |
| helmet | 8.3 | заголовки безопасности (`createApi.ts`) |
| swagger-ui-express | 5.0 | Swagger UI на `/docs` (`routes/docs.routes.ts`) |

Деплой — Render, БД — PostgreSQL на Supabase (только как хостинг БД).

## Структура

Поток запроса: `routes → middlewares → controllers → services → plugins (db / ai / sandbox)`.

```
backend/
├── src/
│   ├── index.ts          env → пул БД → проверка БД → createApi → listen; SIGTERM/SIGINT
│   ├── createApi.ts      createApi({ corsOrigins, db, auth, … }) — сборка приложения без listen (импортируют тесты)
│   ├── config/           env.ts, zod.ts (русская локаль zod по умолчанию)
│   ├── i18n/             locale.ts (языки, разбор Accept-Language), messages.ts (сообщения ошибок на трёх языках), zod.ts (локали zod, своя кыргызская; validationError), content.ts (trText / trList по колонке translations)
│   ├── routes/           health.routes.ts, auth.routes.ts, courses.routes.ts, lessons.routes.ts, exercises.routes.ts, progress.routes.ts, stats.routes.ts (/stats, /achievements), mentor.routes.ts, projects.routes.ts, arena.routes.ts, admin.routes.ts, docs.routes.ts (/docs — Swagger UI, /docs/openapi.json)
│   ├── docs/             openapi.ts — спецификация OpenAPI 3.1 (зеркало docs/API.md; новый эндпоинт — и сюда)
│   ├── middlewares/      cors.ts, locale.ts (req.locale, Content-Language), errorHandler.ts, notFound.ts, validate.ts, auth.ts (requireAuth), rateLimit.ts
│   ├── controllers/      health.controller.ts, auth.controller.ts, courses.controller.ts, lessons.controller.ts, exercises.controller.ts, progress.controller.ts, stats.controller.ts, mentor.controller.ts, projects.controller.ts, arena.controller.ts, admin.controller.ts
│   ├── schemas/          params.schema.ts (idParamsSchema), auth.schema.ts, courses.schema.ts, exercises.schema.ts, progress.schema.ts, mentor.schema.ts, projects.schema.ts, admin.schema.ts
│   ├── types/            auth.ts, courses.ts, exercises.ts, progress.ts, gamification.ts, mentor.ts, projects.ts, admin.ts, express.d.ts (req.user)
│   ├── services/         auth.service.ts, courses.service.ts, lessons.service.ts, exercises.service.ts, progress.service.ts, gamification.service.ts, achievements.service.ts, mentor.service.ts + mentor.prompts.ts (промпты, заранее написанные подсказки) + mentor.offline.ts (офлайн-режим) + mentor.guard.ts (ответ AI не раскрывает решение), projects.service.ts, arena.service.ts, admin.service.ts, checkers/ (проверка ответов без кода)
│   ├── plugins/          db.ts, logger.ts, jwt.ts, password.ts, sandbox/ (index.ts — fork и очередь, runner.ts — дочерний процесс), ai.ts (Claude API)
│   └── utils/            AppError.ts
├── migrations/           001_init.sql, 002_security_indexes.sql, 003_app_role_rls.sql, 004_courses_progress_read.sql, 005_submissions_insert.sql, 006_progress_write.sql, 007_submissions_result.sql, 008_gamification.sql, 009_hint_usage_insert.sql, 010_projects_arena.sql, 011_i18n.sql, 012_admin_role.sql — SQL-миграции node-pg-migrate
├── seeds/                index.ts (CLI), seedDatabase.ts, demo-user.ts, course-js.ts, hints.ts (подсказки без AI), arena.ts (задачи Code Arena), achievements.ts, projects.ts, types.ts, i18n/ (переводы ky и en, translationsFor)
├── scripts/              migrateDownGuard.ts, smoke.ts (`npm run smoke -- <url>`) — служебные CLI (не код API, в dist не попадают)
├── tests/                *.test.ts + helpers/ (testDatabase.ts, testApi.ts, runSeedCode.ts)
├── docs/                 PLAN.md, API.md
├── tsconfig.json         проверка типов: src + tests + seeds + scripts (без emit)
├── tsconfig.build.json   сборка: только src → dist/
└── vitest.config.ts
```

| Папка | Что лежит | Чего там быть НЕ должно |
|---|---|---|
| `config/` | `env.ts`: zod-схемы env и функции `parseEnv(source)` (API) и `parseSeedEnv(source)` (seed: только `DATABASE_URL`, `DEMO_USER_PASSWORD`). Глобального объекта `env` нет — они вызываются в точке входа (`index.ts`, `seeds/index.ts`), значения передаются дальше явно. `zod.ts` включает русскую локаль zod и импортируется первым в `createApi.ts` | бизнес-логика |
| `routes/` | `express.Router()` на домен: путь + middlewares + controller. Файл `<domain>.routes.ts`. Монтируется в `createApi.ts` | логика, SQL |
| `middlewares/` | `cors`, `errorHandler`, `notFound`, `validate(schemas)`, `auth` (`createRequireAuth`, `getAuthUser`), `rateLimit` (`createRateLimit`) | доменная логика |
| `controllers/` | разбор `req`, вызов сервиса, формирование ответа `{ data }`. Файл `<domain>.controller.ts`. Даже тривиальный обработчик (health) живёт здесь, а не в роуте | SQL, прямой доступ к `pg` |
| `services/` | бизнес-логика и SQL-запросы домена через `Db`. Файл `<domain>.service.ts` | `req` / `res` |
| `schemas/` | zod-схемы тела/параметров запросов. Файл `<domain>.schema.ts` | — |
| `plugins/` | подключения к внешнему и инфраструктура: `db.ts` (пул PostgreSQL), `logger.ts` (собственный JSON-логгер, без pino), `jwt.ts`, `password.ts` (bcrypt), `sandbox/` (запуск кода пользователей), `ai.ts` (Claude API) | бизнес-логика |
| `types/` | общие TS-типы (`AuthUser`, расширение `Express.Request`) | — |
| `utils/` | **только** маленькие чистые сущности вне доменов. Сейчас там один `AppError` | всё остальное. Не сваливать сюда код! |

## Архитектурные решения

### B0 — каркас
- **Нет `asyncHandler`.** Express 5 (у нас 5.3) сам передаёт в error-middleware ошибки из `async`-обработчиков. Проверено тестом в `tests/errorHandler.test.ts`. Обёртки над обработчиками не писать.
- **Ошибки.** Ожидаемая ошибка — `throw new AppError(status, code, message, details?)`. Всё остальное `errorHandler` превращает в `500 INTERNAL_ERROR`, пишет сообщение и stack в лог и не отдаёт их клиенту. Ошибки `express.json()` → `400 INVALID_JSON` / `413 PAYLOAD_TOO_LARGE`. Полный список — [docs/API.md](docs/API.md).
- **Валидация.** `validate({ params?, query?, body? })` проверяет части запроса zod-схемами и подменяет их разобранными значениями. `req.query` в Express 5 — геттер, поэтому подменяется через `Object.defineProperty`. Ошибка → `400 VALIDATION_ERROR` с `details: [{ path, message }]`.
- **`.env`** читается флагом Node `--env-file-if-exists` в `dev`, `migrate`, `migrate:down`, `seed`. `npm start` его не читает: на Render переменные задаются в настройках сервиса.

### B1 — база данных
- **Пул без глобального состояния.** `createDb(databaseUrl)` → `{ query, withTransaction, withUserContext, close }`. Пул создаёт точка входа (`index.ts`, `seeds/index.ts`, тест) и сама закрывает. В модулях не импортировать «общий» пул — получать `Db` параметром (с B2 — через `createApi`).
- **Транзакции** — только `db.withTransaction(async (client) => …)`: BEGIN/COMMIT/ROLLBACK и освобождение соединения делает плагин; при ошибке ROLLBACK внутри пробрасывается исходная ошибка.
- **SQL — только параметризованный** (`$1, $2`). jsonb передаётся строкой `JSON.stringify(...)` с `::jsonb`: иначе `pg` превратит JS-массив в массив PostgreSQL.
- **Ошибки подключения** переводит `describeDbError` (`ECONNREFUSED`, `ENOTFOUND`, таймаут, `28P01`, `3D000`, `42P01` → «сначала выполните npm run migrate» и др.). Строка подключения и пароль в сообщения и логи не попадают.
- **Старт API.** `index.ts` проверяет БД (`checkDbConnection`) до `listen`; если база недоступна — лог с причиной и выход с кодом 1. На SIGTERM/SIGINT: `server.close()` + `closeIdleConnections()` → `db.close()` → выход; если дольше 10 с — принудительный выход с кодом 1. `/health` делает `select 1` с таймаутом 2 с (`pingDb`) и при недоступной БД отвечает `503`. Пул: `query_timeout` 15 с на стороне клиента (работает и через pooler Supabase).
- **SSL** в коде не настраивается: режим задаётся параметром `sslmode` в строке подключения. На Supabase работает `sslmode=require&uselibpqcompat=true` (шифрование без проверки сертификата); переход на `verify-full` с CA Supabase — B10.

### B1 — миграции
- node-pg-migrate, файлы — **чистый SQL** `migrations/NNN_name.sql` с секциями `-- Up Migration` и `-- Down Migration`. Новые изменения схемы — **новым файлом** со следующим номером; применённые файлы не редактировать.
- Журнал — таблица `pgmigrations`. Ожидающие миграции применяются в одной транзакции (`--single-transaction`). Повторный `npm run migrate` ничего не делает.
- Миграции **не запускаются при старте API** — только отдельной командой.
- **RLS (миграция 002):**
  - каждая таблица в `public` — с `ENABLE ROW LEVEL SECURITY` в той же миграции, где создана (`tests/security.test.ts` падает на таблице без RLS);
  - миграции и seed подключаются **владельцем таблиц** (`DATABASE_URL`); API — ролью приложения (миграция 003, ниже);
  - `FORCE ROW LEVEL SECURITY` не включать без отдельного архитектурного решения;
  - **роль приложения (миграция 003):** `codequest_app` (NOLOGIN, не владелец, без `BYPASSRLS`) + LOGIN-роль `codequest_api` для production (создаётся вручную, README). `db.withUserContext(userId | null, fn)` первым запросом транзакции ставит `role = codequest_app` и `app.user_id` через `set_config(…, true)` — только на транзакцию. Сессионный `set_config(…, false)` и `SET` без `LOCAL` не использовать — значение переживёт транзакцию на соединении пула;
  - **все запросы API к пользовательским данным и контенту — только через `db.withUserContext`.** Прямой `db.query` к этим таблицам в тестах пройдёт (там сессия владельца), а в production под `codequest_api` упадёт или обойдёт пользовательский контекст;
  - **права — только под текущий код:** новая таблица или новый тип запроса (B3+) — новой миграцией: `GRANT` по колонкам и политика `TO codequest_app` с `nullif(current_setting('app.user_id', true), '')::uuid`. Тест — в `tests/appRole.test.ts`;
  - `password_hash` роль не читает; вход — через `SECURITY DEFINER`-функцию `auth_user_by_email` (EXECUTE только у `codequest_app`, у PUBLIC отозвано);
  - права ролям Supabase Data API (`anon`, `authenticated`, `service_role`) не выдавать;
  - Data API не используется, клиенты в БД не ходят;
  - на настоящем Supabase (проект Code-Quest) проверено 2026-12-03: RLS на 14 таблицах, у ролей Data API нет прав (`42501`); у `postgres` там `BYPASSRLS`, поэтому API работает под `codequest_api` (вход через pooler проверен);
  - `TEST_DATABASE_URL` на рабочий Supabase не направлять — тесты пересоздают схему `public`.
- `migrate:down` защищён `scripts/migrateDownGuard.ts`, который к базе не подключается:
  - отказ при `NODE_ENV=production` или хосте `*.supabase.co|com` (значения из окружения команды, иначе из `.env`);
  - обход — только временный `ALLOW_PRODUCTION_MIGRATE_DOWN=yes` в окружении команды;
  - этот флаг в `.env` блокирует откат; в `env.ts` и `.env.example` флаг не добавлять — API его не читает.
- `overrides` в `package.json` (`glob`, `minimatch`) закрывают уязвимости транзитивных зависимостей `node-pg-migrate`. При обновлении node-pg-migrate пересмотреть их.
- Тесты создают роли `anon` / `authenticated` / `service_role` / `codequest_rls_probe`, только если их нет, и помечают их комментарием `codequest-tests:`. Автоматически роли не удалять; ручная очистка описана в README.
- Соглашения схемы: id контента — `integer GENERATED BY DEFAULT AS IDENTITY`, id пользователей — `uuid`; у контента стабильный `slug UNIQUE`; перечисления — `text + CHECK`; время — `timestamptz`; FK с `ON DELETE CASCADE` от владельца.

### B1 — seed
- `seedDatabase(db)` — upsert по `slug` (`code` у достижений) в одной транзакции: повторный запуск не создаёт дублей, сохраняет id и возвращает вручную изменённый контент к состоянию seed-файлов. Пользовательские таблицы `seedDatabase` не трогает. Исключение — отдельная `seedDemoUser` (`seeds/demo-user.ts`): при заданном `DEMO_USER_PASSWORD` upsert демо-аккаунта по email; хеш меняется, только если пароль другой.
- Форматы jsonb-колонок (`options`, `answer`, `tests`) описаны типами в `seeds/types.ts` — на них опираются проверка ответов (B4) и песочница (B6). `answer` содержит правильный ответ/эталон и **никогда не отдаётся клиенту**.
- Тест `tests/seedContent.test.ts` выполняет эталонные решения и стартовый код через `node:vm` — **это проверка нашего контента, а не песочница**. Код пользователей в процессе API не исполняется (B6).

### B2 — авторизация
- `createApi` собирает сервис и middleware сам: `createAuthService(db, auth)`, `createRequireAuth(secret, service.userExists)`, `createRateLimit(n)`. Глобальных синглтонов нет.
- Все запросы сервиса — через `db.withUserContext`: регистрация генерирует id заранее (`randomUUID`) и вставляет строку под этим id; вход — `withUserContext(null)` + `auth_user_by_email`; `userExists`, `getMe`, `updateMe` — под id из токена.
- `requireAuth` проверяет Bearer JWT (только HS256) **и** что пользователь существует; кладёт `req.user = { id }`. Контроллер берёт его через `getAuthUser(req)`. Причину 401 клиенту не раскрываем.
- Регистрация: users + user_profiles + user_stats в одной транзакции; дубль email ловится по коду `23505`, а не предварительным select. Email — `trim` + lower в zod-схеме.
- В SQL — явные списки колонок; `password_hash` не выбирается нигде, кроме login.
- Пароль ≤ 72 байт UTF-8 (лимит bcrypt) — проверка в `schemas/auth.schema.ts`.
- Rate limit: один экземпляр на register + login (общий счётчик), стоит до `validate`; ответ 429 — через `AppError` в общем формате, поэтому с CORS-заголовками.
- Тесты API — `startTestApi()` из `tests/helpers/testApi.ts` (bcrypt cost 4, высокий лимит; тест лимита собирает своё приложение). `tests/authAppRole.test.ts` доказывает, что эндпоинты работают под `codequest_app`: без одного права роли эндпоинт падает.

### B3 — курсы и карта прогресса
- `GET /courses`, `GET /courses/:id` — оба за `requireAuth`; `requireAuth` создаётся в `createApi` один раз и передаётся во все роутеры.
- Неопубликованные курсы отсекает сервис (`where is_published`): политика `content_read` пропускает весь контент.
- `getLessonStatuses(lessons, completed)` в `courses.service.ts` — чистая функция над сквозным порядком уроков курса (модули по `position`, уроки по `position`) и множеством пройденных; её же использует B4 для `LESSON_LOCKED`. Пройденным считается только `status = 'completed'`.
- Миграция 004: `SELECT (user_id, lesson_id, status)` на `user_progress` + политика `self_select`. Запись прогресса — в B5 отдельной миграцией.

### B4 — уроки и задания
- `GET /lessons/:id`, `GET /exercises/:id`, `POST /exercises/:id/submit` — за `requireAuth`. Доступ к уроку — `getLessonAccess(client, userId, lessonId)` из `courses.service.ts` (те же правила, что в карте): нет урока / курс не опубликован → 404, `locked` → `403 LESSON_LOCKED`. Проверка — на всех трёх эндпоинтах, иначе замок обходится по id задания.
- **Утечка ответов.** Политика `content_read` даёт роли всю строку `exercises`, поэтому защита — только в сервисе: GET выбирает `EXERCISE_COLUMNS` (без `answer`), `toExercise` берёт из `options` только `choices` (там же будут подсказки B8), из `tests` — только открытые. `answer` читается только в submit. Сообщения о неверном ответе правильный ответ не раскрывают. Тест ищет маркер `SECRET_` во всех ответах.
- `services/checkers/`: чистые функции и zod-схемы ответа по типу (`choice`/`concept` — `{ index }`, `fill_blank` — `{ values }`, `predict_output` — `{ output }`); форма ответа клиента совпадает с форматом `answer` в `seeds/types.ts`. `tests/checkers.test.ts` прогоняет все не-кодовые задания seed-курса.
- Submit — одна транзакция `withUserContext`: задание → доступ → тип (`code`/`fix_bug` → `501 NOT_IMPLEMENTED` до B6, без записи) → форма ответа (`400` с `path` `body.answer…`) → проверка → `insert into submissions` (каждая попытка). Без `RETURNING`: у роли нет SELECT на `submissions`. Сюда же встанут B5 (завершение урока) и B7 (XP).
- Миграция 005: `INSERT (user_id, exercise_id, answer, status)` на `submissions` + политика `self_insert` (`WITH CHECK`). `result` — B6, `used_hint` — B8.

### B5 — прогресс
- Урок с заданиями завершается в транзакции submit: `startLesson` (upsert `in_progress` с настоящим `DO UPDATE` — блокирует строку, параллельные попытки в одном уроке идут по очереди) → запись попытки → после `passed` `completeLessonIfSolved` (по каждому заданию урока, включая `code`/`fix_bug`, есть `passed`). Завершённый урок не откатывается. Параллельность проверена только логически: PGlite — одна сессия.
- `POST /progress/lesson-complete` — только для уроков без заданий (иначе `409 LESSON_HAS_EXERCISES`), идемпотентно.
- `GET /progress`: курс — `?courseId` или первый опубликованный; `nextLessonId` — первый `current` (`getCourseLessonStatuses`), `lastLessonId` — по `started_at` / `completed_at`.
- Миграция 006: `submissions` — `SELECT (user_id, exercise_id, status)` + `self_select`; `user_progress` — `SELECT (started_at, completed_at)`, `INSERT (user_id, lesson_id, status, completed_at)`, `UPDATE (status, completed_at)` + `self_insert` / `self_update`. `attempts` не используется — прав нет.
- XP хранить журналом `xp_events` (решение для B7, PLAN).

### B6 — песочница
- Пользовательский код **никогда** не исполняется в процессе API — только через `plugins/sandbox`: `createSandbox()` создаётся в `createApi` (можно передать свою через `ApiConfig.sandbox`) и передаётся в `createExercisesService`.
- Процесс: `fork(runner, { env: {}, execArgv: ["--max-old-space-size=64", "--permission", "--allow-fs-read=<runner>"] })`, `stdio` только IPC. Протокол: runner шлёт `ready` → получает `{ code, calls, timeoutMs }` → отвечает `result`. Выход до `ready` — сбой песочницы (500, `SandboxFailure`); выход после — ошибка кода ученика (обычно память). Жёсткий kill через `timeoutMs + 500` мс после `ready`; лимит один на код и все тесты.
- **runner.ts**: в dev/тестах Node исполняет `.ts` сам (удаление типов), после сборки — `dist/plugins/sandbox/runner.js`. Пакет `"type": "commonjs"` → в runner только `require`, `import` не работает. Ничего, кроме `node:vm`, не подключать: `--allow-fs-read` разрешает только сам файл runner.
- **vm**: `createContext(vm.constants.DONT_CONTEXTIFY, { codeGeneration: { strings: false, wasm: false }, microtaskMode: "afterEvaluate" })`. С обычным `createContext({})` глобальный объект — объект процесса runner, и `this.constructor.constructor("return process")()` отдавал `process` (тест в `tests/sandbox.test.ts`). Никаких объектов процесса в контекст не передавать (`console` создаётся внутри контекста). Наружу — только строки (JSON); сравнение с `expected` — в процессе API (`isDeepStrictEqual`).
- Код ученика — скрипт, каждый `call` — в том же контексте (тесты seed читают переменные верхнего уровня).
- Submit — три шага: загрузка + доступ (транзакция) → проверка (песочница **вне** транзакции: зависший запуск не держит соединение пула) → запись попытки и прогресса (транзакция). Очередь полна → `503 SANDBOX_BUSY`.
- Скрытые тесты: клиенту только «Скрытый тест N» и `passed`; полный результат — в `submissions.result` (миграция 007: `INSERT (result)`, чтения нет).
- `tests/sandbox.test.ts` прогоняет эталоны и стартовый код всех `code` / `fix_bug` seed-курса через настоящую песочницу.

### B7 — геймификация
- Правила (XP, уровень, серия, дневная цель, достижения) — docs/API.md, «Геймификация»; формулы — чистые функции в `gamification.service.ts` (`levelForXp`, `exerciseXp`, `nextStreak`, `effectiveStreak`, `localDate`).
- **Время** — `ApiConfig.now` (по умолчанию `new Date()`), передаётся в сервисы как `Clock`. Дата дня — в JS (`Intl`, `timezone` профиля), в SQL передаётся готовая `date`: часовой пояс проверен по `Intl`, PostgreSQL может знать не все имена.
- **Начисление** — `applyReward(client, userId, now, { exercise?, lesson?, activity })` в той же транзакции, что запись попытки (submit, шаг 3) или завершение урока-теории. Первым делом `select … from user_stats … for update` — начисления пользователя идут по очереди. Порядок блокировок: `user_progress` → `user_stats`; не менять.
- Журнал `xp_events` (миграция 008): одна строка на начисление, `day` — дата в поясе пользователя (`todayXp`), `without_hint` фиксируется при начислении. «Первое решение / завершение» = вставка прошла (`on conflict … do nothing` по уникальным частичным индексам).
- Серия засчитывается верной попыткой (в том числе повторной) или первым завершением урока. Хранимый `streak_current` после пропуска дня устаревает — показывать только через `effectiveStreak` (`/stats` и `/auth/me`).
- Достижения — `grantAchievements` (`achievements.service.ts`), счётчики по `criteria.type` (`projects_completed` — с B9).
- Миграция 008: `xp_events` (SELECT/INSERT своих), `user_stats` UPDATE (`xp, level, streak_*, last_active_date, updated_at`) + `self_update`, `user_achievements` SELECT/INSERT, `hint_usage` SELECT (`user_id, exercise_id`).

### B8 — AI-наставник
- Контракт — docs/API.md, «AI Mentor». Внешние AI вызываются только в `plugins/`: `ai.ts` — Claude (`@anthropic-ai/sdk`, `claude-haiku-5-5`), `aiProviders.ts` — Groq и Gemini (OpenAI-совместимый Chat Completions, fetch) и цепочка `createAiChain` (Groq → Gemini → Claude; `429` → пауза по `retry-after`/60 с, 400/401/403/404 → 10 мин и `logger.error`, сбой/таймаут → 30 с, непригодный ответ → без паузы). Цепочку из заданных ключей собирает `buildMentorAi` в `index.ts`; в `ApiConfig.ai` значения по умолчанию нет — без него режим без AI. Тесты передают поддельный `AiClient`; `tests/ai.test.ts` проверяет SDK с подменённым `fetch`, без сети.
- **Демо не падает без AI:** любая ошибка Claude (сеть, таймаут 15 с, 4xx/5xx, отказ, обрыв, пустой ответ) → ответ из офлайн-режима, `source: "fallback"` (см. «После B10»). В лог — `describeAiError` (тип и статус), не ключ и не промпт; ошибка настройки (`isAiConfigError`: 400/401/403/404) — отдельным сообщением.
- **Ответ задания в модель не попадает:** сервис не выбирает `answer` и скрытые тесты; промпт собирает `buildHintPrompt` из условия, вариантов, стартового кода, открытых тестов, кода и ошибки ученика. Данные ученика — в тегах; системный промпт велит не считать их инструкциями. Тест с маркером `SECRET_` проверяет промпт.
- **Решение, написанное моделью, не уходит ученику:** модель может вывести решение из условия сама. `services/mentor.guard.ts` (`revealsSolution`) сравнивает ответ AI с эталоном (`code`/`fix_bug` — 80% значимых строк, которых нет в стартовом коде, `predict_output` — вывод от 8 символов; без пробелов, `;` и различий кавычек). Эталон читается отдельным запросом (`loadAnswer`) — только для проверки, в промпт не идёт. Совпало → `logger.warn` и офлайн-ответ (`/mentor/hint`, `/mentor/chat` по заданию). `tests/mentorGuard.test.ts` прогоняет все задания seed.
- Запрос к Claude — **вне** транзакции (как песочница). `hint_usage` пишется до вызова AI: уровень следующей подсказки и снятие бонуса ×1,5 (B7) не зависят от того, ответил ли AI.
- Подсказки без AI — `seeds/hints.ts` (по 3 на задание); новое задание в seed без подсказок не пройдёт `tests/seedContent.test.ts`. Подсказка не должна содержать ответ — это тоже проверяет тест.
- Rate limit `/mentor/*` — 20/мин на пользователя (`createRateLimit(n, { key })`, ключ `user:<id>`), после `requireAuth`.
- Миграция 009: `hint_usage` — `INSERT (user_id, exercise_id)` + `self_insert`.

### После B10 — чат и офлайн-режим наставника
- **Наставник отвечает всегда, `503` нет.** Без AI или при сбое: `/mentor/hint` — объяснение ошибки из `error` + замечания к `code` + подсказка уровня; `/mentor/explain` и `/mentor/chat` — `offlineAnswer` (`services/mentor.offline.ts`): разбор частых ошибок JS, `reviewCode`, абзац теории урока (`findInLesson`), словарь тем. В офлайн-модуле — только то, что верно всегда; готовых решений нет. `source` честный: `"ai"` только от модели.
- `POST /mentor/chat`: сервер историю не хранит (миграции нет), клиент присылает до 10 реплик; схема проверяет чередование ролей и что последняя — `assistant`. История уходит в Claude как `messages` (`AiRequest.history`), новый вопрос с контекстом — последним. Контекст — `exerciseId` **или** `lessonId`.
- **Чат по заданию = помощь:** один раз пишет `hint_usage` (`insert … where not exists`) — снимает бонус ×1,5, уровень `/mentor/hint` не растит. Задача Arena → `MENTOR_DISABLED` (общая `loadExercise`).
- `npm run smoke -- … --require-ai` падает, если наставник ответил не через Claude: так проверяется ключ на Render.

### B9 — мини-проекты и Code Arena
- Контракт — docs/API.md, «Мини-проекты» и «Code Arena».
- **Проект проверяется тестами** в песочнице; чек-лист — памятка (`checklist_state` — массив boolean). Статус считает `projectStatus`: `completed` → `locked` (модуль не пройден) → `in_progress` → `available`. Закрытый проект: `GET` — можно, отметки и сдача — `403 PROJECT_LOCKED`.
- Сдача проекта — те же три шага, что submit кода; песочница общая (одна на `createApi`), `runInSandbox` — из `exercises.service.ts`. В транзакции: `user_projects` (`on conflict do nothing` + `for update`) → `applyReward({ project })`. Порядок блокировок `user_projects` → `user_stats` не менять.
- **Задача Arena — `exercises.arena = true` и `lesson_id IS NULL`** (CHECK из миграции 010 не даёт заданию без урока быть не-Arena). Всё, что читает `lesson_id`, обязано учитывать `null`: `assertLessonOpen(…, null)` пропускает проверку, submit не трогает прогресс уроков, наставник отвечает `MENTOR_DISABLED`.
- **Разбор (`GET /exercises/:id/review`) — единственное место, где клиенту уходят `answer` и скрытые тесты**, и только для `arena` после верной попытки или 3 попыток (`REVIEW_AFTER_ATTEMPTS`). Для заданий уроков разбора нет.
- Миграция 010: `exercises.lesson_id` nullable + CHECK; `user_projects.submitted_code`; права и политики на `user_projects` (без DELETE, `result_url` не выдан).

### B10 — подготовка к деплою
- `helmet()` — сразу после CORS: заголовки безопасности на всех ответах, включая ошибки (`tests/health.test.ts`).
- **`trust proxy` — только числом хопов** (`ApiConfig.trustProxy`, env `TRUST_PROXY`, обязательна в production). `true` запрещён: клиент подделал бы IP через `X-Forwarded-For` и обошёл rate limit. По умолчанию 0 — заголовок игнорируется.
- `engines.node >= 22.18.0`: с этой версии Node 22 исполняет `.ts` без флага (нужно песочнице в dev/тестах). На 22.13 тесты песочницы падают (проверено в Docker). Проверено на Windows (25.2) и Linux (Docker, 22.23.5).
- `scripts/smoke.ts` — `runSmoke(url, origin?)` по HTTP; тест `tests/smoke.test.ts` гоняет его против настоящего сервера на засеянной PGlite.

### B11 — три языка (ky, ru, en)
- Контракт — docs/API.md, «Язык ответов». Язык — только `Accept-Language` (`localeMiddleware` сразу после helmet → `req.locale`, в сервисы — параметром `locale`); `profile.locale` его не меняет. Запасной язык — `ru` по каждому полю.
- **Ошибки:** `AppError(status, code, message: Localized)`; `errorHandler` выбирает язык. В zod-схемах свои сообщения — `zodMessage("key")` (ключ из `ZOD_MESSAGES`), текст подставляет `validate`. Кыргызской локали в zod нет — своя в `src/i18n/zod.ts`.
- **Контент:** колонка `translations jsonb` (миграция 011) — `{ ky: {...}, en: {...} }`; русский остаётся в основных колонках. Списки (`choices`, `hints`, `checklist`, имена `tests`) — той же длины и в том же порядке: иначе `trList` отдаёт русский. Из `translations` клиенту уходят только известные поля.
- **Тесты кода:** имена переводятся по номеру только в ответе (`testNames`, `toPublicTests(…, names)`); песочница и `submissions.result` получают исходные.
- **Наставник:** `LANGUAGE_RULES[locale]` в системном промпте, офлайн-тексты и `disclaimer` — на трёх языках.
- Новый контент в seed без переводов ky и en не пройдёт `tests/i18nContent.test.ts`.

### Админка (MVP, миграция 012)
- Контракт — docs/API.md, «Админка». Роли две: `student` (по умолчанию) и `admin` в `users.role`. У `codequest_app` есть только `SELECT (role)` — роль не задать при регистрации и не сменить через API; администратора создаёт seed (`seedAdminUser`, `ADMIN_USER_PASSWORD`).
- Проверка роли — два уровня: `assertAdmin` (`is_app_admin()`) в начале каждой транзакции `admin.service.ts` и сами SECURITY DEFINER-функции `admin_overview`, `admin_list_users`, `admin_set_course_published` (без роли — `42501`, сервис превращает в `403 FORBIDDEN`). Чужие строки `users`/`user_stats` и запись в `courses` — только через эти функции, RLS не ослабляется.
- Статус курса — существующая `courses.is_published`: черновики отсекает `courses.service` (B3), админу они видны (`content_read`).

### B1 — CORS
- `middlewares/cors.ts` (пакет `cors`) подключён **первым** в `createApi`, поэтому CORS-заголовки есть и у ответов с ошибками.
- Только точное совпадение с allowlist `CORS_ORIGINS`; `*` и `origin: true` запрещены; `credentials` выключены (авторизация — Bearer JWT, не cookies). Если когда-нибудь появятся cookies — отдельное решение с пересмотром политики.
- Чужой origin и запрос без `Origin` получают обычный ответ без CORS-заголовков (не 403). `Vary: Origin` — на всех ответах.
- `localhost` разрешается только конфигурацией (дефолт вне production), не в коде. В production `CORS_ORIGINS` обязательна. Автоматического разрешения preview-доменов Vercel нет.

## Правила
- Единый формат ответа: успех `{ "data": ..., "meta"?: ... }`, ошибка `{ "error": { "code": "...", "message": "...", "details"?: ... } }`.
- Входные данные всегда валидируются через `validate` и zod, даже если клиент уже проверил.
- Схема БД меняется **только миграциями**. Ручные правки в Supabase запрещены.
- Секреты только в `.env` (в git — `.env.example`). Supabase service-role ключ никогда не отдаётся клиентам.
- Логи без паролей, токенов, ключей и строки подключения. В `errorHandler` логируется `req.path` без query-строки.
- Авторизация (с B2): JWT в `Authorization: Bearer <token>` — одинаково для web и Flutter.


## Тесты
- Эндпоинты — через `startTestApi()` / `createApi(testApiConfig(db))` + `supertest`, без запуска сервера.
- Middleware — на маленьком `express()`-приложении внутри теста (`tests/errorHandler.test.ts`, `tests/validate.test.ts`).
- **БД — только на настоящем PostgreSQL**, без моков: `startTestDatabase()` из `tests/helpers/testDatabase.ts`.
  - по умолчанию — PGlite в процессе теста (у каждого файла своя база, файлы идут параллельно);
  - если задан `TEST_DATABASE_URL` — используется эта база: **схема `public` в ней удаляется и пересоздаётся**, поэтому имя базы обязано содержать `test`; файлы идут последовательно.
  - миграции в тестах — `migrate(url, "up" | "down")` — тот же движок и та же таблица, что у `npm run migrate`.
- `npm run typecheck` проверяет типы `src/`, `tests/`, `seeds/` и `scripts/`; `npm run build` собирает только `src/`.

## Команды

```bash
npm run dev           # dev-сервер с перезапуском (tsx watch), читает .env, http://localhost:4000
npm test              # vitest run — все тесты (поднимает PGlite, PostgreSQL не нужен)
npm run test:watch    # vitest в режиме наблюдения
npm run typecheck     # tsc -p tsconfig.json — src + tests + seeds + scripts
npm run build         # tsc -p tsconfig.build.json → dist/
npm start             # node dist/index.js (после build), .env не читает
npm run migrate       # применить новые миграции (читает DATABASE_URL из .env)
npm run migrate:down  # откатить одну последнюю миграцию (отказ в production и на Supabase)
npm run seed          # записать учебный контент (идемпотентно; после migrate)
```

## Перед тем как сказать «готово»
- `npm test`, `npm run typecheck` и `npm run build` проходят.
- Новый или изменённый эндпоинт описан в [docs/API.md](docs/API.md).
- Новая переменная окружения добавлена в `src/config/env.ts`, `.env.example` и таблицу в README.
- Изменение схемы — новой миграцией + тестом в `tests/migrations.test.ts` или тесте домена.

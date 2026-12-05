# CodeQuest — план до демо

> Реализация — по задачам в порядке B0–B10. Чекбоксы `- [ ]` — для отслеживания.

**Цель:** к демо показать полный сценарий: новичок входит → открывает курс JS → проходит урок → пишет код → получает понятную проверку → видит XP/прогресс после перезагрузки → получает подсказку AI → завершает mini-project. Всё на production URL.

**Архитектура:** Express API (Render) — единственная точка доступа к PostgreSQL (Supabase). Код пользователя исполняется в отдельном дочернем процессе с таймаутом и лимитом памяти. Next.js (Vercel) и позже Flutter — тонкие клиенты одного REST-контракта.

**Стек:** Express 5, TypeScript 7, pg, zod 4, jsonwebtoken, bcryptjs, helmet, cors, express-rate-limit, node-pg-migrate, vitest + supertest, @anthropic-ai/sdk. Логгер — собственный `plugins/logger.ts` (pino не используется). Что уже установлено — см. [AGENTS.md](../AGENTS.md#стек).

**Спецификация:** полное ТЗ — [PROJECT_SPEC.md](PROJECT_SPEC.md) (перенесено из `CodeQuest_TZ_Hackathon.pdf`); правила папок — [AGENTS.md](../AGENTS.md). Этот файл — план реализации, а не требования: при расхождении с ТЗ сначала фиксируем решение здесь или в API.md, а не меняем PROJECT_SPEC.

---

## 0. Карта: критерии демо (раздел 9 ТЗ) → что их закрывает

| # | Критерий демо | Backend | Таблицы / сиды |
|---|---|---|---|
| 1 | Регистрация / вход в demo-аккаунт | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | `users`, `user_profiles`, сид demo-юзера |
| 2 | Открыть курс JavaScript | `GET /courses`, `GET /courses/:id` (с модулями, уроками, статусами) | `courses`, `modules`, `lessons`, сид курса |
| 3 | Пройти урок, интерактивное задание | `GET /lessons/:id`, `POST /exercises/:id/submit` (quiz/fill/predict) | `exercises`, `submissions` |
| 4 | Написать код, понятный результат | `POST /exercises/:id/submit` → sandbox → `{passed, tests[]}` | `submissions` |
| 5 | Прогресс и XP после обновления | `GET /progress`, `GET /stats` | `user_progress`, `user_stats` |
| 6 | AI Mentor даёт подсказку | `POST /mentor/hint`, `POST /mentor/explain` | `hint_usage` |
| 7 | Mini-project / следующий этап | `GET /projects`, `POST /projects/:id/complete` | `projects`, `user_projects` |
| 8 | Web на production URL | Vercel | — |
| 9 | API и БД без ручного запуска | Render + health-check + keep-alive | — |
| 10 | Команда объясняет архитектуру | `docs/API.md`, схема в README, слайд | — |

---

## Global Constraints (из ТЗ, действуют на все задачи)

- Пользовательский код не исполняется в основном процессе API; лимит времени и памяти; нет доступа к секретам и БД.
- Пароли — только хеш (bcrypt). Секреты — только env. Service-role ключ Supabase не уходит в клиенты.
- Rate limit на login/register и `/mentor/*`.
- Единый формат ошибок `{ error: { code, message, details? } }`.
- Схема БД — только миграциями; PK/FK и индексы на частых связях.
- Даты в БД — `timestamptz` (UTC); дневные границы для streak считает backend по `user_profiles.timezone`.
- XP не поощряет повторное прохождение одного задания.
- CORS: только allowlist из `CORS_ORIGINS` (домен Vercel; `http://localhost:3000` — через конфигурацию для локальной разработки). Без wildcard `*`, без `credentials` (авторизация — Bearer JWT, cookies не используются).
- Демо-данные без реальной персональной информации.
- AI-ответ сопровождается пометкой «может содержать ошибки» (поле `disclaimer` в ответе).

## Review Focus (что легко сломать и что надо покрыть тестами)

1. **Бесконечный цикл / огромная аллокация в коде пользователя** (`while(true){}`, `new Array(1e9)`) → ответ за ≤3 с со статусом `timeout`/`memory`, API живо. Тест в задаче B6.
2. **Повторная отправка уже решённого задания** → `xpAwarded: 0`, XP в `user_stats` не растёт. Тест в B7.
3. **Доступ к закрытому уроку по прямому id** (`GET /lessons/:id` для урока, чей prerequisite не пройден) → `403 LESSON_LOCKED`. Тест в B4.
4. **Протухший/поддельный JWT и чужие данные** → `401`, и пользователь никогда не видит чужие submissions/progress. Тест в B2.
5. **Streak на границе суток и при пропуске дня** (два занятия в один день → +0; пропуск → сброс в 1). Тест в B7.

---

## Этап 1 — BACKEND (текущий фокус)

### B0. Основа проекта (каркас, конфиг, тесты) — ✅ выполнено 2026-12-02

Пути ниже даны от корня репозитория backend (`backend/` = корень).

**Сделано:**
- `package.json`: скрипты `dev` (`tsx watch --env-file-if-exists=.env src/index.ts`), `build`, `start` (`node dist/index.js`), `test`, `test:watch`, `typecheck`; добавлены `zod`, `typescript`, `@types/node`, `tsx`, `vitest`, `supertest`, `@types/supertest`; убраны `nodemon`, `ts-node`.
- `tsconfig.json`: `"types": ["node"]`, `"include": ["src"]`, `target es2023`.
- Файлы: `.gitignore`, `.env.example`, `src/config/env.ts`, `src/createApi.ts`, `src/index.ts`, `src/utils/AppError.ts`, `src/middlewares/{errorHandler,notFound,validate}.ts`, `src/plugins/logger.ts`, `src/controllers/health.controller.ts`, `src/routes/health.routes.ts`, `tests/{health,errorHandler,validate,env}.test.ts`.
- [docs/API.md](API.md): `GET /health`, формат ответов и ошибок.

**Фактические интерфейсы (на момент B0; изменения в B1: `createApi({ corsOrigins })`, `DATABASE_URL` в env):**
- `parseEnv(source): { NODE_ENV, PORT, CORS_ORIGINS: string[] }` — zod; при ошибке бросает `Error` с именем переменной. Вызывается в `index.ts`; глобального `env` нет.
- `createApi(): Express`
- `class AppError extends Error { constructor(status: number, code: string, message: string, details?: unknown) }`
- `validate({ params?, query?, body? }): RequestHandler`

**Отличия от исходного плана (осознанные):**
- `asyncHandler` не создан: Express 5.3 сам ловит ошибки async-обработчиков (покрыто тестом).
- `DATABASE_URL`, `JWT_*`, `ANTHROPIC_API_KEY` не добавлены в env — переехали в B1, B2, B8.
- Скрипты `migrate` / `seed` перенесены в B1.
- Добавлено сверх плана: коды `INVALID_JSON` (400) и `PAYLOAD_TOO_LARGE` (413), `health.controller.ts`, обработка SIGTERM, скрипты `typecheck` и `test:watch`.

**Проверки:**
- [x] `GET /health` → `200 { data: { status: "ok" } }`; `GET /nope` → `404 NOT_FOUND`; битый JSON → `400 INVALID_JSON`.
- [x] `AppError(400,"X","m")` → `400 { error: { code: "X", message: "m" } }`; обычный `Error` (в т.ч. из async) → `500 INTERNAL_ERROR` без stack.
- [x] `validate`: ошибки с путями `body.*` / `params.*`, приведение типов, отбрасывание лишних полей; `parseEnv`: значения по умолчанию и ошибки.
- [x] `npm test` (14/14), `npm run typecheck`, `npm run build` зелёные; собранный сервер и `npm run dev` отвечают на `/health`.

### B1. БД: plugin + миграции + сиды + CORS — ✅ выполнено 2026-12-02

**Сделано:**
- **БД:** `src/plugins/db.ts` — фабрика `createDb(databaseUrl, { max?, connectionTimeoutMs? })` → `{ query, withTransaction, close }`; `checkDbConnection(db)`; `describeDbError(error)`; класс `DbConnectionError`. Глобального пула нет: его создаёт `index.ts`, при SIGTERM/SIGINT закрывает после `server.close()`. API при старте проверяет базу и при недоступности завершается с кодом 1 и понятной причиной.
- **Env:** `DATABASE_URL` обязательна (`postgres://` / `postgresql://`, значение в ошибки не попадает); `CORS_ORIGINS` ужесточена (см. ниже).
- **Миграции:** node-pg-migrate 9, SQL-файлы. `migrations/001_init.sql` (Up + Down). Команды `npm run migrate` / `npm run migrate:down` — отдельные, при старте API не выполняются. Журнал — таблица `pgmigrations`, все ожидающие миграции в одной транзакции.
- **Seeds:** `seeds/index.ts` (CLI `npm run seed`), `seeds/seedDatabase.ts` (upsert по `slug` / `code` в одной транзакции), данные: `course-js.ts`, `achievements.ts`, `projects.ts`, форматы jsonb — `types.ts`.
- **CORS:** `src/middlewares/cors.ts` (пакет `cors`), подключён первым в `createApi({ corsOrigins })`.
- **Тесты и инструменты:** `tsconfig.json` (проверка типов `src` + `tests` + `seeds`) и `tsconfig.build.json` (сборка только `src`); `vitest.config.ts`; тестовая БД — `tests/helpers/testDatabase.ts`.

**Схема `001_init.sql`** — таблицы из раздела 5 ТЗ + `hint_usage`: `users`, `user_profiles`, `courses`, `modules`, `lessons`, `exercises`, `submissions`, `user_progress`, `user_stats`, `achievements`, `user_achievements`, `projects`, `user_projects`, `hint_usage`. PK/FK везде, `ON DELETE CASCADE` от пользователя и от курса вниз, индексы `modules(course_id, position)`, `lessons(module_id, position)`, `exercises(lesson_id, position)`, `submissions(user_id, exercise_id)`, `hint_usage(user_id, exercise_id)`. Время — `timestamptz`.

**Seed-контент:** курс «JavaScript с нуля» (`javascript-basics`, опубликован): 4 модуля × 3 урока = 12 уроков, 36 заданий (по 3 на урок, типы в уроке не повторяются, в каждом уроке есть `code`; в курсе все 6 типов из ТЗ). 12 `code` + 3 `fix_bug` по 3–5 тестов. 6 достижений (`first_lesson`, `first_code`, `no_hints_5`, `streak_3`, `module_done`, `project_done`). 3 проекта: Quiz Game (после модуля «Условия»), To-Do List и Expense Tracker (после «Функции и массивы»).

**Отличия от исходного плана (осознанные):**
- **Демо-пользователь (`seeds/demo-user.ts`) перенесён в B2:** для него нужен хеш пароля, а выбор алгоритма хеширования — часть авторизации.
- **`slug` у `modules`, `lessons`, `exercises`** (в плане был только у курсов/проектов) — нужен для идемпотентного upsert и стабильных id.
- **`users.email`** — `text UNIQUE` + `CHECK (email = lower(email))` вместо `citext`: не требует расширения PostgreSQL. Приводить email к нижнему регистру будет сервис регистрации (B2).
- **Перечисления** (`type`, `status`, `level`) — `text + CHECK`, а не `enum`-типы: новое значение добавляется обычной миграцией.
- **`projects`** дополнены `starter_code`, `tests`, `xp_reward`, `position` — без тестов проект нельзя проверить в B9. Эталонные решения проектов хранятся только в seed-файле (для теста контента), в БД не пишутся.
- Дополнительные служебные колонки: `courses.created_at`, `modules.description`, `user_profiles.updated_at`, `user_progress.started_at`, `user_stats.updated_at`, `hint_usage.id`.
- **Интерфейс БД** — фабрика `createDb()` вместо модульного объекта `db`: так тесты создают свои пулы и нет глобального состояния.
- **API теперь не стартует без БД** (в B0 стартовал всегда).
- **Тестовая БД:** вместо обязательного `TEST_DATABASE_URL` по умолчанию поднимается PGlite (движок PostgreSQL в WASM, dev-зависимость) — тесты работают без установленного PostgreSQL. `TEST_DATABASE_URL` поддерживается как опция (имя базы обязано содержать `test`, схема `public` пересоздаётся).
- Пункт плана «`tests/db.test.ts`: после сида ≥12 уроков» реализован в `tests/seed.test.ts`; `tests/db.test.ts` проверяет сам плагин.
- Подсказки для фоллбэка AI Mentor (`hints`) в seed не добавлены — это B8.

**CORS — фактическое поведение:**
- Origin из списка → `Access-Control-Allow-Origin: <этот origin>`. `Vary: Origin` ставится **на все ответы** (и без CORS-заголовков), чтобы кэши не путали ответы для разных origin.
- Чужой origin и запрос без `Origin` → обычный ответ без CORS-заголовков. Preflight от чужого origin проходит дальше по маршрутам (обычно `404`) — тоже без CORS-заголовков.
- Preflight от разрешённого origin → `204`, методы `GET,POST,PATCH,DELETE`, заголовки `Content-Type,Authorization`, `Max-Age: 600`. `credentials` выключены, `*` не используется.
- `CORS_ORIGINS`: в production обязательна; в development/test по умолчанию `http://localhost:3000`; отклоняются `*`, пути, query, fragment, `/` в конце, не-http(s), пустые элементы и пустое значение.

**Проверки:**
- [x] `npm run migrate` на чистой БД проходит; повторный — `No migrations to run!`; `migrate:down` → `migrate` снова работает (командами и тестом `tests/migrations.test.ts`).
- [x] `npm run seed` идемпотентен: второй запуск — те же количества и те же id; ручные правки возвращаются к seed (`tests/seed.test.ts`, плюс реальный двойной запуск команды).
- [x] Seed без миграций падает с подсказкой «сначала выполните npm run migrate».
- [x] Контент: каждое эталонное решение `code`/`fix_bug` и проектов проходит свои тесты, стартовый код — нет; ожидаемый вывод `predict_output` совпадает с реальным (`tests/seedContent.test.ts`).
- [x] Плагин БД: параметризованные запросы, пул, commit/rollback, ошибка подключения → `DbConnectionError` без пароля, повторный `close()` (`tests/db.test.ts`).
- [x] CORS: все 10 критериев (allow-origin, `Vary`, чужой origin, без Origin, preflight 204, `Authorization`/`Content-Type`, 404 с CORS, нет credentials, нет `*`, отклонение невалидных `CORS_ORIGINS`) — `tests/cors.test.ts`, `tests/env.test.ts`, плюс `curl` к собранному API.
- [x] Типы `tests/` и `seeds/` проверяются `npm run typecheck`.
- [x] `npm test` (126/126), `npm run typecheck`, `npm run build` зелёные.

**Не проверено в B1** (нет доступа / вне окружения):
- Подключение к Supabase и SSL — перенесено в B10.
- Тесты на «настоящем» сервере PostgreSQL (локальный PG 18 требует пароль, Docker не запущен): все проверки шли на PGlite (`select version()` → «PostgreSQL 19.0 (PGlite)»). Ветка `TEST_DATABASE_URL` проверена на отдельно запущенном `pglite-server`: полный прогон 126/126 последовательно, база без `test` в имени отклоняется. Запуск на PG 18: `TEST_DATABASE_URL=postgres://…/codequest_test npm test`.
- Реальные ошибки «неверный пароль» и «нет базы» (PGlite их не воспроизводит) — проверено только сопоставление кодов `28P01` / `3D000` с сообщениями.
- Корректное завершение по SIGTERM/SIGINT — на Windows сигнал не отправить из тестовой оболочки; код есть, вживую не проверен.

### B1.1. Исправления по аудиту B1 — ✅ выполнено 2026-12-02

**Сделано:**
- **`migrations/002_security_indexes.sql`:**
  - RLS (`ENABLE ROW LEVEL SECURITY`, без `FORCE`) на всех 14 таблицах;
  - отзыв всех прав у `anon`, `authenticated`, `service_role` на таблицы, последовательности и функции `public` и в default privileges текущей роли (блок выполняется, только если роли существуют, — на обычном PostgreSQL ничего не делает);
  - 7 индексов для FK: `submissions(exercise_id)`, `user_progress(lesson_id)`, `user_achievements(achievement_id)`, `user_projects(project_id)`, `hint_usage(exercise_id)`, `lessons(prerequisite_lesson_id)`, `projects(required_module_id)`. Ни у одной из этих колонок раньше не было индекса, где она стоит первой.
- **`migrate:down` защищён:** `scripts/migrateDownGuard.ts` запускается перед node-pg-migrate и отменяет откат при `NODE_ENV=production` или если `DATABASE_URL` указывает на `*.supabase.co` / `*.supabase.com`. Окончательные правила флага `ALLOW_PRODUCTION_MIGRATE_DOWN` — в B1.2.
- **Тесты:** `tests/security.test.ts` (эмуляция ролей и default privileges Supabase), `tests/migrateDownGuard.test.ts`; `tests/migrations.test.ts` учитывает две миграции.

**Стратегия RLS (временная):**
- Data API Supabase не используется. Frontend и Flutter ходят только в Express API, к БД доступа не имеют, ключи Supabase (anon / service_role) им не выдаются.
- **Backend пока подключается как владелец таблиц:** API, миграции и seed используют одну роль (`postgres` в Supabase).
- **Владелец обходит RLS, потому что `FORCE ROW LEVEL SECURITY` не включён.** Поэтому backend работает без политик и без дополнительных `GRANT`. `FORCE` не включаем без отдельного архитектурного решения.
- Политик нет: для всех ролей, кроме владельца, RLS запрещает любые строки, а у ролей Data API ещё и отобраны права (`permission denied`).
- **Правило для новых миграций:** каждая новая таблица в `public` — с `ENABLE ROW LEVEL SECURITY` в той же миграции. `tests/security.test.ts` упадёт, если найдёт таблицу без RLS.
- Откат 002 выключает RLS и удаляет индексы, но **права ролям Data API не возвращает** — намеренно.
- **Отдельная роль приложения и полноценные RLS-политики под нашу JWT-авторизацию** — см. **B2.1** (инфраструктура готова, миграция ждёт проверки Supabase).
- **Настоящая проверка Supabase ещё не выполнена** (только эмуляция на PGlite; проверка — B10).

**Seed и production-контент:** повторный `npm run seed` перезаписывает поля существующих записей курса, модулей, уроков, заданий, достижений и проектов значениями из seed-файлов (ручные правки контента теряются) и снова публикует курс (`is_published = true`). Записи, удалённые из seed-файлов, в БД **остаются**: seed ничего не удаляет и не снимает с публикации. Пользовательские таблицы не затрагиваются.

**Проверки:**
- [x] `tests/security.test.ts`:
  - RLS на 14 таблицах;
  - нет политик;
  - у `anon` / `authenticated` / `service_role` нет прав ни на одну таблицу и последовательность;
  - `SELECT` / `INSERT` / `DELETE` от их имени → `42501`;
  - таблица, созданная после миграции, прав не получает;
  - роль с явным `GRANT SELECT` видит 0 строк;
  - владелец читает и пишет;
  - down → up;
  - FK-индексы есть, дублей нет.
- [x] CLI на `pglite-server`: `migrate` (001 + 002) → повторный `migrate` (`No migrations to run!`) → `migrate:down` (002) → `migrate` (002) → `seed`.
- [x] `migrate:down` с `NODE_ENV=production` и с хостом `*.supabase.co` → отказ, выход с кодом 1, без подключения к БД.
- [x] `npm test`, `npm run typecheck`, `npm run build` зелёные.

**Не проверено:** настоящий Supabase. Роли и default privileges Supabase эмулированы на PGlite по документации. Если в проекте Supabase права по умолчанию заданы глобально, а не для схемы `public`, отзыв default privileges их не снимет: права на **существующие** таблицы отзываются в любом случае, но будущие таблицы могут снова получить гранты. Проверка — в B10.

### B1.2. Финальная стабилизация B1 — ✅ выполнено 2026-12-02

**Сделано:**
- **`overrides` в `package.json`:** `glob ^14.0.7`, `minimatch ^11.0.10`; `package-lock.json` обновлён.
  - Фактическое дерево: `node-pg-migrate@9.0.0 → glob@14.0.7 → minimatch@11.0.10`, плюс `path-scurry@3.0.3` и новая зависимость `@isaacs/nonrecursive-glob-match@1.1.0`. Других потребителей glob / minimatch в дереве нет, `npm ls` без ошибок.
  - Совместимость: node-pg-migrate импортирует только `glob()` и вызывает его лишь с `--use-glob`; обычные `up` / `down` читают каталог через `readdir`. Проверены CLI `migrate` / `migrate:down` и весь набор тестов.
  - `npm audit`: 0 уязвимостей (было 2 moderate).
- **Флаг `ALLOW_PRODUCTION_MIGRATE_DOWN` — только явный и временный.** Исправлена несогласованность: раньше guard запускался с `--env-file-if-exists=.env`, и флаг, записанный в `.env`, работал бы как постоянное разрешение. Теперь:
  - guard запускается **без** `--env-file` и сам читает `.env` (`node:util` `parseEnv`): `NODE_ENV` / `DATABASE_URL` — из окружения команды, иначе из `.env` (тот же приоритет, что у node-pg-migrate);
  - флаг принимается **только из окружения команды**;
  - флаг в `.env` с любым значением → откат отменяется даже для локальной базы;
  - разрешённый откат production сопровождается предупреждением `ВНИМАНИЕ`;
  - API флаг не читает, в `env.ts` и `.env.example` его нет (осознанное исключение из правила AGENTS.md про новые переменные).
- **Тестовые роли:** `tests/security.test.ts` помечает созданные им роли комментарием `codequest-tests: …` и не трогает уже существующие. Автоматического удаления ролей нет. Условия и SQL ручной очистки — в README, раздел «Тестовые роли PostgreSQL и их очистка».
- **RLS:** стратегия не менялась, `FORCE` не включён. Документация явно говорит:
  - backend — владелец таблиц;
  - владелец обходит RLS без `FORCE`;
  - отдельная роль и политики — B2;
  - Supabase не проверен.

**Проверки:**
- [x] `npm audit` → 0; `npm ls` без invalid.
- [x] `tests/migrateDownGuard.test.ts`:
  - правила, включая приоритет окружения над `.env`, отказ при флаге в `.env` и override с предупреждением;
  - CLI в отдельном каталоге с тестовым `.env` → коды выхода 1 / 0 без подключения к БД.
- [x] `tests/security.test.ts`: созданная тестом роль помечена; существующая роль не помечается.
- [x] Реальные команды на `pglite-server`: `migrate` → повторный `migrate` → `migrate:down` → `migrate` → `seed`.
- [x] `npm run migrate:down` с production-настройками: отказ до подключения к БД (сервер БД не запущен — отказ приходит от guard, а не ошибка подключения).
- [x] `npm test`, `npm run typecheck`, `npm run build` зелёные.


### B2. Auth

**Файлы:** `schemas/auth.schema.ts`, `services/auth.service.ts`, `controllers/auth.controller.ts`, `routes/auth.routes.ts`, `middlewares/auth.ts`, `middlewares/rateLimit.ts`, `plugins/jwt.ts`, `plugins/password.ts`, `types/auth.ts`, `types/express.d.ts`, `config/zod.ts`, `seeds/demo-user.ts`, `tests/auth.test.ts`, `tests/demoUser.test.ts`, `tests/helpers/testApi.ts`.

**Перенесено из B0:**
- [x] `JWT_SECRET` (обязательная), `JWT_EXPIRES_IN` в `parseEnv`, `.env.example`, README.
- [x] Русские тексты ошибок валидации: в zod 4 есть `z.locales.ru` — подключить через `z.config(...)` и проверить тестом на `details[].message`.

**Перенесено из B1:**
- [x] Демо-аккаунт `seeds/demo-user.ts` (`demo@codequest.dev`) + его `user_profiles` и `user_stats`; хеш — тем же алгоритмом, что и регистрация. Seed остаётся идемпотентным (upsert по email).
  - **Отличие от исходного плана:** пароль берётся из `DEMO_USER_PASSWORD`, в `.env.example` он **пустой** (не готовое значение) — чтобы скопированный пример не создал аккаунт с известным паролем на production. Пусто → демо-аккаунт пропускается. Хеш обновляется, только если пароль сменился; id и прогресс сохраняются.
- [x] `createApi` начинает принимать `db` (сейчас `createApi({ corsOrigins })`), `index.ts` передаёт пул из `createDb`.
- [x] Сервис регистрации приводит email к нижнему регистру: в БД стоит `CHECK (email = lower(email))`.

**Из аудита B1:**
- [x] `/health` проверяет БД (`select 1` с коротким таймаутом) через переданный `db`; при недоступной БД — `503`. Сейчас после падения БД `/health` продолжает отвечать `200`.
- [x] `statement_timeout` / `query_timeout` в пуле (`plugins/db.ts`), чтобы зависший запрос не держал соединение вечно.
- [x] Таймаут на завершение по SIGTERM (`server.closeIdleConnections()` + принудительный выход через N секунд).
- [x] **Роль приложения и RLS-политики** — миграция 003, применена на Supabase 2026-12-03. Подробности — раздел **B2.1** ниже.

**CORS вместе с авторизацией (middleware подключён в B1, здесь — проверка на реальных эндпоинтах):**
- [x] Preflight `OPTIONS /auth/login` (разрешённый `Origin`, `Access-Control-Request-Method: POST`, `Access-Control-Request-Headers: content-type`) → 204, POST и `Content-Type` разрешены.
- [x] Preflight `OPTIONS /auth/me` с `Access-Control-Request-Headers: authorization` → 204, `Authorization` разрешён.
- [x] Реальный `GET /auth/me` с разрешённым `Origin` и валидным Bearer → 200 + `Access-Control-Allow-Origin`.
- [x] Ошибки авторизации тоже несут CORS-заголовки для разрешённого origin: `401` (нет/поддельный токен), `409 EMAIL_TAKEN`, `429` от rate limit (rate limit стоит после CORS).
- [x] Чужой `Origin` на `/auth/*` → без `Access-Control-Allow-Origin`.
- [x] Ни один ответ `/auth/*` не ставит cookies (`Set-Cookie` отсутствует) и не содержит `Access-Control-Allow-Credentials`.

**Интерфейсы:**
- `POST /auth/register {email, password(min 8), name}` → `201 { data: { token, user } }`
- `POST /auth/login {email, password}` → `200 { data: { token, user } }`
- `GET /auth/me` → `{ data: { user, profile, stats } }`
- `PATCH /auth/me {name?, avatar?, timezone?, dailyGoalXp?}` (Profile/Settings)
- `requireAuth: RequestHandler` → кладёт `req.user: { id }` (email не нужен ни одному обработчику; проверяется, что пользователь существует); JWT в `Authorization: Bearer` (одинаково для web и Flutter). Выход — на клиенте (удаление токена).
- `createRateLimit(10)` — один экземпляр на register + login (общий счётчик) по IP; `mentorLimiter` 20 req/мин/user — B8.

- [x] Тесты (`tests/auth.test.ts`, 49; `tests/demoUser.test.ts`, 5): регистрация → 201; дубль email → `409 EMAIL_TAKEN`; плохой пароль → `401 INVALID_CREDENTIALS` (то же сообщение, что и для несуществующего email); `/auth/me` без токена → 401, с поддельным → 401; в ответе нет `password_hash`; 11-й login за минуту → 429.
- [x] Регистрация создаёт `user_profiles` и `user_stats` в одной транзакции.

### B2.1. Роль приложения и RLS — ✅ выполнено (подготовка 2026-12-02, миграция 003 — 2026-12-03)

**Статус:** выполнено. Ниже — история: сначала (2026-12-02) инфраструктура и проект роли без миграции, затем (2026-12-03) проверка Supabase и миграция 003. Итог — подраздел «Миграция 003» в конце B2.1.

**Аудит (на PGlite, 2026-12-02):**
- API, `npm run migrate` и `npm run seed` подключаются **одной ролью** из `DATABASE_URL` — `postgres`.
- `postgres` — **владелец** всех 14 таблиц. RLS включён на всех (`relrowsecurity`), `FORCE` — ни на одной, политик — 0. Владелец без `FORCE` RLS не подчиняется, поэтому **сейчас RLS API не ограничивает**: защита данных пользователя держится только на `where user_id = $1` в коде сервисов.
- На PGlite `postgres` ещё и `SUPERUSER` + `BYPASSRLS`. **О Supabase это ничего не говорит**: там у `postgres` другие атрибуты (`rolsuper`, `rolbypassrls`, `rolcreaterole` нужно посмотреть — см. чек-лист).

**Проект роли (2026-12-02; реализован миграцией 003 с уточнениями ниже):**
- `codequest_app` — групповая роль `NOLOGIN`, на неё выдаются права. Для подключения API — отдельная `codequest_api LOGIN … IN ROLE codequest_app` с паролем из секрета Render. Пароль **не** пишется в миграцию и в git.
- Атрибуты: `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`; не владелец ни одной таблицы → RLS к ней применяется без `FORCE`.
- Права — **по таблицам**, без `GRANT ALL` и без `ALL TABLES IN SCHEMA`:
  - `USAGE` на схему `public`;
  - контент (`courses`, `modules`, `lessons`, `exercises`, `achievements`, `projects`) — только `SELECT`;
  - пользовательские таблицы — `SELECT` / `INSERT` / `UPDATE` по факту запросов сервисов (`DELETE` — только если появится эндпоинт);
  - `USAGE` на последовательности identity-колонок, куда API вставляет строки (`submissions`, `hint_usage`);
  - никаких прав на `pgmigrations`, никаких DDL. Миграции и seed остаются под владельцем.
- Политики — под роль `codequest_app`, вида `using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)`. `nullif` обязателен: на переиспользованном соединении после сброса значение — пустая строка, а не `NULL`. Контент — `for select using (true)`.
- `FORCE ROW LEVEL SECURITY` не нужен: роль приложения не владелец.

**Сделано:**
- `plugins/db.ts`: `db.withUserContext(userId, fn)` — транзакция, первый запрос которой `select set_config('app.user_id', $1, true)`:
  - параметризовано (`SET LOCAL` параметров не принимает);
  - `is_local = true`: значение исчезает при `COMMIT` / `ROLLBACK`, сбрасывать вручную нечего; совместимо с transaction pooler;
  - id проверяется как uuid до открытия транзакции.
- JWT-система и Supabase Auth не тронуты. Сервисы B2 **пока не переведены** на `withUserContext`: под ролью-владельцем это ничего не меняет и добавляет запросы. Переводить — вместе с миграцией 003.
- `tests/userContext.test.ts` (12): пул `max: 1`, тот же `pg_backend_pid()`; id виден внутри транзакции; **не виден** после `COMMIT`, после исключения, после ошибки SQL, в следующей обычной `withTransaction`; следующий пользователь видит только себя; некорректный id отклоняется без транзакции. Красная фаза подтверждена: с `is_local = false` 7 тестов падают из-за утечки.

**Ограничение локальной проверки:** pglite-socket обслуживает все соединения **одной** сессией Postgres (у двух клиентов один `pg_backend_pid`, транзакции идут по очереди). Поэтому параллельные пользователи на разных соединениях на PGlite не проверяются — тест есть, но доказательной силы для параллельности не имеет. Нужен прогон `npm test` с `TEST_DATABASE_URL` на настоящем PostgreSQL.

**Что проверить на Supabase до миграции 003** (только чтение; на тестовом проекте или read-only запросами, не на production изменениями):
```sql
select version();
select rolname, rolsuper, rolbypassrls, rolcreaterole, rolcanlogin, rolinherit
  from pg_roles where rolname in ('postgres', 'codequest_app', 'codequest_api');
select pg_get_userbyid(defaclrole) as grantor, defaclnamespace::regnamespace as schema, defaclobjtype, defaclacl
  from pg_default_acl;
select relname, relrowsecurity, relforcerowsecurity, pg_get_userbyid(relowner) as owner
  from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r';
```
1. Может ли `postgres` создавать роли и выдавать членство (`rolcreaterole`, версия PostgreSQL — правила `CREATEROLE` менялись в 16).
2. Есть ли у `postgres` `BYPASSRLS` (на политики для `codequest_app` не влияет, но важно для понимания, кто обходит RLS).
3. Подключается ли собственная LOGIN-роль через **session pooler** (`codequest_api.<ref>`) — Render ходит только через pooler (IPv4). Проверять на тестовом проекте.
4. Default privileges проекта: не получит ли новая роль права автоматически, и не выдаёт ли Supabase права на будущие таблицы глобально.
5. Не заняты ли имена `codequest_app` / `codequest_api`.

**Проверено на настоящем Supabase (2026-12-03, проект Code-Quest `<ref>`, регион ap-northeast-1, session pooler):**
- PostgreSQL **17.12**. `postgres`: `rolsuper = false`, **`rolbypassrls = true`**, **`rolcreaterole = true`**, `rolcanlogin = true`; член ролей `anon` / `authenticated`. Значит: создавать `codequest_app` / `codequest_api` эта роль может; API под `postgres` обходит RLS даже при `FORCE` (BYPASSRLS) — второй уровень защиты возможен **только** под отдельной ролью. Имена `codequest_app` / `codequest_api` свободны.
- Права по умолчанию до миграций: `postgres` выдавал `anon` / `authenticated` / `service_role` на новые таблицы `D x t m` (TRUNCATE, REFERENCES, TRIGGER, MAINTAIN), на последовательности и функции — ничего. После миграции 002 у `postgres` в `public` остались права только себе. Права по умолчанию от `supabase_admin` (полные для ролей Data API) касаются только объектов, которые создаёт `supabase_admin`; наши таблицы создаёт `postgres`.
- `npm run migrate` (001 + 002) через session pooler — успешно, повторный запуск — `No migrations to run!`; `npm run seed` — 1 курс, 4 модуля, 12 уроков, 36 заданий, 6 достижений, 3 проекта.
- RLS: 14 из 14 таблиц, `FORCE` — 0, политик — 0, владелец — `postgres`. Без RLS только `pgmigrations`.
- У `anon` / `authenticated` / `service_role` нет прав ни на одну таблицу и последовательность `public`. `SET ROLE` в каждую из них → `SELECT users`, `SELECT courses`, `SELECT pgmigrations`, `INSERT courses` → `42501` (12 из 12, в транзакции с откатом).
- API (`npm run dev`) на этой базе: `/health` 200, register 201, login 200, неверный пароль 401, `GET /auth/me` 200, `PATCH /auth/me` 200, без токена 401. Тестовый пользователь удалён.
- `migrate:down` для этого `DATABASE_URL` → guard отказывает (код 1) без подключения.
- SSL: `sslmode=verify-full` (и `require` без libpq-совместимости) → `SELF_SIGNED_CERT_IN_CHAIN`: сертификат подписан CA Supabase, которого нет в Node. Работает `sslmode=require&uselibpqcompat=true` — шифрование **без** проверки сертификата.

**Ещё не проверено:** параллельные транзакции `withUserContext` на разных соединениях настоящего PostgreSQL (`npm test` с `TEST_DATABASE_URL` на рабочий проект запускать **нельзя** — тесты пересоздают схему `public`; нужен отдельный тестовый проект или локальный PostgreSQL).

**Вопросы дизайна (2026-12-02) — как решены в миграции 003:**
- Роли — объекты всего сервера → миграция создаёт только `codequest_app` (NOLOGIN, `IF NOT EXISTS`, без секретов) и не удаляет её при откате; LOGIN-роль `codequest_api` с паролем — вручную (README).
- Запросы без пользователя → `login`: `withUserContext(null)` + `SECURITY DEFINER`-функция `auth_user_by_email`; `register`: id генерирует API (`randomUUID`) и ставит его в `app.user_id` до вставки — политика `WITH CHECK (id = …)`; `userExists`: контекст из `sub` токена (чужой или удалённый id → 0 строк → 401).
- Будущие чтения чужих данных (B3–B9, например рейтинги) и доступ к `submissions` / прогрессу / достижениям / проектам / подсказкам — права и политики добавляются миграциями этих эндпоинтов.
- Политика на `app.user_id` защищает от ошибок в коде API, **не** от утечки пароля роли: любой, кто подключился ролью приложения, может сам выставить `app.user_id`.

**Миграция 003 (`migrations/003_app_role_rls.sql`) — 2026-12-03:**
- `codequest_app`: `NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`, создаётся только если её нет; `GRANT codequest_app TO CURRENT_USER` — владелец может переключаться в неё (PostgreSQL 16+ не даёт создателю права `SET` автоматически).
- Права (только под текущий код): `USAGE` на `public`; `SELECT` на 6 таблиц контента; `users`: `SELECT (id, email, name, created_at)`, `INSERT (id, email, password_hash, name)`, `UPDATE (name)`; `user_profiles`: `SELECT`, `INSERT (user_id)`, `UPDATE (avatar, timezone, daily_goal_xp, updated_at)`; `user_stats`: `SELECT`, `INSERT (user_id)`. `DELETE`, `TRUNCATE`, DDL, `pgmigrations` и остальные таблицы — нет.
- 14 политик `TO codequest_app`: `content_read` (`USING (true)`) на контент; `self_select` / `self_insert` / `self_update` на `users` и `user_profiles`, `self_select` / `self_insert` на `user_stats` — по `nullif(current_setting('app.user_id', true), '')::uuid`.
- `auth_user_by_email(text)` — `SECURITY DEFINER`, `STABLE`, `search_path = pg_catalog, pg_temp`; `REVOKE ALL FROM PUBLIC` (и от ролей Data API), `EXECUTE` только `codequest_app`.
- Down: функция, политики и права удаляются; роль и членство остаются.
- Код: `db.withUserContext(userId | null, fn)` — первым **отдельным** запросом `set_config('role', 'codequest_app', true), set_config('app.user_id', …, true)` (смена роли действует со следующего запроса); `auth.service` целиком через него; `APP_DATABASE_URL` в env (обязательна в production; вне production — `DATABASE_URL`), `index.ts` подключает API по ней.

**Тесты (PGlite):**
- [x] `tests/appRole.test.ts` (20): атрибуты роли; не владелец, нет `CREATE` в `public`; матрица прав по таблицам и колонкам; все политики только `TO codequest_app`; под ролью — пользователь видит только свои строки, без пользователя — 0 строк и контент читается, чужой `UPDATE` → 0 строк, чужой `INSERT` → `42501`, `password_hash` / `submissions` / `pgmigrations` / DDL / изменение контента / удаление → `42501`; функция входа; down → up.
- [x] `tests/userContext.test.ts` (13): роль и id внутри транзакции, `null`; после COMMIT / исключения / ошибки SQL / в обычной `withTransaction` — ни роли, ни id на том же соединении (`pg_backend_pid` совпадает).
- [x] `tests/authAppRole.test.ts` (3): без `SELECT` на `user_stats` → `/auth/me` 500, без `EXECUTE` на функцию → login 500, без `INSERT` на `users` → register 500 — доказательство, что API работает под ролью, а не владельцем.
- [x] `tests/security.test.ts`: политики только для `codequest_app`; функцию входа `anon` / `authenticated` / `service_role` вызвать не могут (`42501`), у PUBLIC нет `EXECUTE`. `tests/env.test.ts`: `APP_DATABASE_URL`.
- [x] `npm test` (271), `typecheck`, `build`, `npm audit` (0).

**На Supabase (2026-12-03):**
- [x] Пробный прогон: весь Up 003 в `BEGIN … ROLLBACK` + проверки под ролью (0 пользователей без контекста, только своя строка, чужой `UPDATE` → 0, `password_hash` / DDL / `pgmigrations` → `42501`, функция входа работает); после отката — ни роли, ни политик.
- [x] `npm run migrate` → `003_app_role_rls`; 14 политик; `codequest_app` без LOGIN и `BYPASSRLS`.
- [x] `codequest_api` создана с SCRAM-хешем (пароль не уходил в SQL открытым текстом, есть только в локальном `.env`): LOGIN, член только `codequest_app`, без опасных атрибутов.
- [x] Вход `codequest_api.<ref>` через session pooler — работает. Под ней без переключения роли: `users` → 0 строк; `password_hash`, `pgmigrations`, DDL, `delete from courses`, `delete from users` → `42501`; контент читается.
- [x] API (`npm run dev`) на `APP_DATABASE_URL`: health 200, register 201, повторный email 409, login 200, неверный пароль 401, `/auth/me` 200, PATCH 200 (запись через политику), без токена 401; `pg_stat_activity` показывает соединение `codequest_api`. Тестовые пользователи удалены.
- [ ] Render: задать `APP_DATABASE_URL` (codequest_api) — B10.

### B3. Курсы и карта прогресса

**Файлы:** `services/courses.service.ts`, `controllers/courses.controller.ts`, `routes/courses.routes.ts`, `tests/courses.test.ts`.

**Интерфейсы:**
- `GET /courses` → список опубликованных + `progressPercent` для текущего юзера.
- `GET /courses/:id` → курс + `modules[].lessons[]` со статусом `completed | current | locked`.
- `getLessonStatuses(userId, courseId): Map<lessonId, Status>` — урок открыт, если пройден `prerequisite_lesson_id` или (при null) предыдущий по `position`; первый урок курса всегда открыт.

- [x] Тест: новый юзер — 1-й урок `current`, остальные `locked`; после complete 1-го — 2-й `current`.

**Выполнено (2026-12-03):**
- Контракт — docs/API.md, раздел «Курсы и карта прогресса»: оба эндпоинта 🔒, `CourseSummary` (`lessonsCount`, `completedLessons`, `progressPercent` — целое, 0 у курса без уроков), карта `modules[].lessons[]` без текста урока и заданий; неопубликованный или несуществующий курс → `404 NOT_FOUND`; `id` не целое положительное → `400`.
- Порядок уроков сквозной по курсу (модули, затем уроки по `position`): первый урок модуля 2 открывается после последнего урока модуля 1. Пройденным считается только `completed`; `current` — открыт и не пройден (с prerequisites их может быть несколько).
- Миграция 004 (`004_courses_progress_read.sql`): `GRANT SELECT (user_id, lesson_id, status) ON user_progress` + политика `self_select` `TO codequest_app`. Down — политика и права удаляются.
- Тесты: `tests/courses.test.ts` (16, своя фикстура: 2 модуля, prerequisite, черновик, пустой курс; изоляция пользователей; без права на `user_progress` → 500), `tests/appRole.test.ts` (права и политика `user_progress`, откат 004), правки откатов в `security` / `migrations`. `npm test` 290, `typecheck`, `build` — 0.
- Supabase: пробный прогон Up 004 в `BEGIN … ROLLBACK` (политика только для `codequest_app`, `INSERT` → `42501`), затем `npm run migrate` → `004_courses_progress_read`. Под `codequest_api`: register 201, `GET /courses` 200 (курс JS, 12 уроков, 0 %), `GET /courses/1` 200 (4 модуля, первый урок `current`, остальные `locked`), без токена 401, нет курса 404, `abc` 400; тестовый пользователь удалён.

### B4. Уроки и задания (без кода)

**Файлы:** `services/lessons.service.ts`, `services/exercises.service.ts`, `services/checkers/` (`choice.ts`, `fillBlank.ts`, `predictOutput.ts`, `concept.ts`), контроллеры/роуты/схемы, `tests/exercises.test.ts`.

**Интерфейсы:**
- `GET /lessons/:id` → урок + `exercises[]` **без** `answer` и скрытых тестов; `403 LESSON_LOCKED` если закрыт.
- `GET /exercises/:id` → то же для одного задания.
- `POST /exercises/:id/submit { answer }` → `{ data: { status, passed, feedback, tests?, xpAwarded, levelUp?, newAchievements[] } }`
- `checkAnswer(exercise, answer): Promise<CheckResult>` — диспетчер по `type`; `code`/`fix_bug` → sandbox (B6).

- [x] Тесты: правильный/неправильный ответ для каждого не-кодового типа; в `GET` нет поля `answer`; закрытый урок → 403; `fill_blank` нормализует пробелы.

**Выполнено (2026-12-03):**
- Контракт — docs/API.md, раздел «Уроки и задания». `Exercise` отдаёт `choices` (только варианты из `options`) и открытые `tests`; ответы, подсказки и скрытые тесты не отдаются. Замок (`403 LESSON_LOCKED`) и `404` для черновиков — на всех трёх эндпоинтах.
- Форма `answer` в submit совпадает с форматом `exercises.answer` из seed: `{ index }`, `{ values }`, `{ output }`. Неверная форма → `400` (`body.answer…`), неверное значение → `failed`. `fill_blank`: обрезка краёв и схлопывание пробелов, регистр важен; `predict_output`: `\r\n`, хвостовые пробелы и пустые строки по краям не учитываются.
- Каждая попытка пишется в `submissions`. `xpAwarded: 0` и `newAchievements: []` — до B7; прогресс урока — B5.
- **Временно до B6:** submit для `code` / `fix_bug` → `501 NOT_IMPLEMENTED` (попытка не сохраняется); GET для них работает (стартовый код и открытые тесты).
- `concept.ts` отдельным файлом не заведён: `concept` проверяется тем же чекером, что `choice` (`{ index }`).
- Миграция 005 (`005_submissions_insert.sql`): `GRANT INSERT (user_id, exercise_id, answer, status) ON submissions` + политика `self_insert` `TO codequest_app`; SELECT нет.
- Тесты: `tests/exercises.test.ts` (своя фикстура с маркерами `SECRET_`; без `INSERT` на `submissions` → 500), `tests/checkers.test.ts` (все не-кодовые задания seed-курса принимают свой эталон), `tests/appRole.test.ts` (права, политика и откат 005). `npm test` 334, `typecheck`, `build` — 0.
- Supabase: пробный прогон Up 005 в `BEGIN … ROLLBACK` (своя попытка пишется, чужая и SELECT → `42501`), затем `npm run migrate` → `005_submissions_insert`. Под `codequest_api`: `GET /lessons/1` 200 без ответов, submit choice → `failed` / `passed`, code → 501, закрытый урок 403, неверная форма 400, попытки записаны; тестовый пользователь удалён.

### B5. Прогресс

**Файлы:** `services/progress.service.ts`, контроллер/роут, `tests/progress.test.ts`.

**Интерфейсы:**
- Урок считается завершённым автоматически, когда пройдены все его задания (вызывается из submit) — отдельный `POST /progress/lesson-complete` оставляем для уроков-теорий без заданий.
- `GET /progress` → `{ courseId, percent, lastLessonId, nextLessonId, completedLessons[] }` — даёт «Продолжить урок» и «рекомендацию следующего шага» для Dashboard.

- [x] Тест: после всех заданий урока он `completed`, `nextLessonId` указывает на следующий.

**Выполнено (2026-12-03):**
- Контракт — docs/API.md, раздел «Прогресс». Решения по открытым местам: `GET /progress` — один курс, `?courseId` необязателен (по умолчанию первый опубликованный); `lastLessonId` — по `started_at` / `completed_at` без новых колонок; `nextLessonId` — первый `current`; в ответ submit добавлено `lessonCompleted` (эта попытка завершила урок); `lesson-complete` для урока с заданиями → `409 LESSON_HAS_EXERCISES`.
- Завершение считает и `code` / `fix_bug`: **до B6 ни один урок seed-курса завершить нельзя** — в каждом есть задание с кодом. Исключать их ради достижимости не стали.
- Миграция 006 (`006_progress_write.sql`): чтение своих попыток (`user_id, exercise_id, status`), запись `user_progress` (`status`, `completed_at`), политики `self_select` / `self_insert` / `self_update`.
- Тесты: `tests/progress.test.ts` (автозавершение, неверная попытка после завершения, изоляция, `/progress`, `lesson-complete`, без `UPDATE` на `user_progress` → 500 и откат попытки), `tests/appRole.test.ts` (права 006, точный upsert и завершение под ролью, откат 006). `npm test` 352, `typecheck`, `build` — 0.
- Не проверено: две параллельные попытки в одном уроке на настоящем PostgreSQL (PGlite — одна сессия).
- Supabase: пробный прогон Up 006 в `BEGIN … ROLLBACK` с теми же запросами под ролью (upsert ×2, завершение урока, чужой `UPDATE` → 0 строк, `select answer` → `42501`), затем `npm run migrate` → `006_progress_write`. Под `codequest_api`: `GET /progress` 200, submit → `lessonCompleted: false` (в уроке есть код), `lesson-complete` → 409, `?courseId=999999` → 404; тестовый пользователь удалён.

### B6. Sandbox для кода пользователя

**Файлы:** `plugins/sandbox/index.ts`, `plugins/sandbox/runner.js` (дочерний процесс), `tests/sandbox.test.ts`.

**Интерфейс:** `runTests(code: string, tests: TestCase[], opts?: { timeoutMs = 2000 }): Promise<{ status: 'passed'|'failed'|'error'|'timeout', tests: { name, passed, expected, actual, error? }[], stdout: string }>`; `TestCase = { name, call: string /* "sum(2,3)" */, expected: unknown, hidden?: boolean }`.

**Подход:** `child_process.fork(runner.js, { env: {}, execArgv: ['--max-old-space-size=64'] })`; в runner — `node:vm` с контекстом только `console`(перехват), без `require`/`process`; `vm.Script.runInContext({ timeout })` + внешний `setTimeout → child.kill()`; ограничение stdout 10 КБ; размер кода ≤ 20 КБ (zod). Один процесс на запрос; очередь с concurrency 2.

**Ограничение из seed (B1):** тесты первых уроков читают переменные верхнего уровня (`call: "message"`, `"area"`). Поэтому код ученика выполняется как скрипт в контексте, а каждый `call` — **в том же контексте** после него; оборачивать код ученика в функцию нельзя. Результат сравнивается как значения JSON (объекты из vm-контекста имеют чужие прототипы). Так же устроен `tests/helpers/runSeedCode.ts`.

> `vm` сам по себе не граница безопасности — защиту даёт отдельный процесс без env/секретов + kill по таймауту. Для демо достаточно; в README «ограничения MVP» это проговариваем (вариант на будущее — Piston/Judge0).

- [x] Тесты: верное решение → `passed`; неверное → `failed` с `expected/actual`; синтаксическая ошибка → `error` с понятным сообщением; `while(true){}` → `timeout` ≤3 с; `process.env` / `require('fs')` → `error`; API отвечает на `/health` во время зависшего запуска.

**Выполнено (2026-12-03):**
- `plugins/sandbox/index.ts` (fork, очередь: 2 одновременно, 20 ждут → `503 SANDBOX_BUSY`, жёсткий kill) и `runner.ts` (дочерний процесс). Отличия от плана: runner — `.ts` (Node удаляет типы сам; после сборки — `runner.js`), а не `.js`; дополнительно `--permission` (нет файлов, процессов, workers), `DONT_CONTEXTIFY`, запрет `eval` / `new Function` / wasm, промисы внутри лимита времени; лимит 2 с — общий на код и все тесты.
- **Найдено и исправлено при тестах:** с `vm.createContext({})` код ученика получал `process` runner-а через `this.constructor.constructor("return process")()` (файлы были закрыты `--permission`, но, например, сигнал родителю отправить было можно). Исправлено `DONT_CONTEXTIFY`, есть регрессионные тесты.
- Контракт — docs/API.md, «Проверка кода»: `answer: { code }` до 20 000 символов; `status` += `error` / `timeout`; `tests[]` (скрытые — только «Скрытый тест N» и `passed`), `output`. Временный `501 NOT_IMPLEMENTED` из B4 убран.
- Submit разделён на три шага: песочница работает вне транзакции БД.
- Миграция 007 (`007_submissions_result.sql`): `GRANT INSERT (result) ON submissions`.
- Тесты: `tests/sandbox.test.ts` (39: результаты, таймауты, память, побеги из контекста, очередь, все 15 заданий `code` / `fix_bug` seed-курса — эталон проходит, стартовый код нет), `tests/exercises.test.ts` (проверка кода через API, `/health` во время зависшего запуска, без права на `result` → 500), `tests/progress.test.ts` (урок с кодом завершается). `npm test` 397, `typecheck`, `build` — 0; собранный `dist` проверен вручную (passed / побег → EvalError / timeout).
- Supabase: пробный прогон Up 007 в `BEGIN … ROLLBACK`, затем `npm run migrate` → `007_submissions_result`. Под `codequest_api`: урок 1 курса JS решён целиком (choice, predict_output, code эталоном; стартовый код → «Пройдено тестов: 0 из 3») → `lessonCompleted: true`, `/progress` 8 %, урок 2 открыт; тестовый пользователь удалён.
- Не проверено: песочница на Linux / Render (B10); минимальная версия Node для `--permission` и удаления типов (сейчас проверено на 25.2) — закрепить в B10.

### B7. Геймификация: XP, уровни, streak, достижения

**Файлы:** `services/gamification.service.ts`, `services/achievements.service.ts`, `controllers/stats.controller.ts`, `routes/stats.routes.ts`, `tests/gamification.test.ts`.

**Интерфейсы:**
- `awardForSubmission(client, userId, exercise, usedHint): Promise<{ xpAwarded, levelUp, newAchievements }>` — вызывается в транзакции submit.
- XP: только первое `passed` по заданию; `xp_reward` задания; ×1.5 без подсказок (`hint_usage` по этому заданию нет); +XP урока при его завершении.
- Уровень: `level = floor(sqrt(xp / 50)) + 1` (L2=50, L3=200, L4=450 XP).
- Streak: по дате в `timezone` пользователя: та же дата → без изменений; вчера → +1; иначе → 1.
- `GET /stats` → `{ xp, level, xpToNextLevel, streakCurrent, streakBest, todayXp, dailyGoalXp }`
- `GET /achievements` → каталог с `earned/earnedAt`.

- [ ] **Из аудита B1:** хранить начисленный XP с датой (например, новая миграция `submissions.xp_awarded integer NOT NULL DEFAULT 0` или журнал `xp_events`). Без этого не посчитать `todayXp` и дневную цель из ТЗ 3.2: в `user_stats` есть только общий `xp`. Решить до реализации B5/B7.
  - **Решено 2026-12-03 (перед B5):** журнал `xp_events` (`user_id`, `amount`, `reason` — `exercise` | `lesson` | `project`, ссылка на задание / урок / проект, `created_at`), миграция в B7. Колонка `submissions.xp_awarded` не подходит: XP за урок, завершённый через `POST /progress/lesson-complete`, не связан ни с одной попыткой. `todayXp` = сумма `amount` за сегодня в `timezone` пользователя.
- [x] Тесты из Review Focus #2 и #5; бонус без подсказки; выдача `first_code` ровно один раз.

**Выполнено (2026-12-03):**
- Контракт — docs/API.md, «Геймификация»: `GET /stats`, `GET /achievements`; в ответах submit и `lesson-complete` — `xpAwarded`, `levelUp`, `newAchievements` (`{ code, title, description, icon }`).
- Решения по открытым местам: ×1,5 округляется вверх (`5 → 8`); `xpAwarded` включает XP урока; `first_code` — только тип `code`; серия засчитывается верной попыткой (и повторной) или первым завершением урока, неверная — нет; «без подсказки» фиксируется при начислении; `streakCurrent` в `/stats` и `/auth/me` — `0` после пропуска дня; смена часового пояса на западный серию не сбрасывает и не сдвигает последний активный день назад; `project_done` — с B9.
- Интерфейс отличается от плана: вместо `awardForSubmission(client, userId, exercise, usedHint)` — `applyReward(client, userId, now, { exercise?, lesson?, activity })` (общий для submit и `lesson-complete`; подсказку проверяет сам по `hint_usage`). Время — `ApiConfig.now`.
- Миграция 008 (`008_gamification.sql`): журнал `xp_events` — к решённой форме добавлены `day` (дата в поясе пользователя), `without_hint`, `CHECK` «reason ↔ ссылка», уникальные частичные индексы; права роли на `user_stats` (UPDATE), `user_achievements`, `hint_usage` (чтение). Осознанное отступление от правила «права только под текущий код»: SELECT / INSERT на `xp_events.project_id` выданы заранее под XP проектов (B9), кодом B7 не используются.
- Начисление сериализовано `SELECT … FOR UPDATE` строки `user_stats`. Параллельные попытки проверены только в PGlite (одна сессия).
- Тесты: `tests/gamification.test.ts` (24: формулы, XP и повтор, подсказка, урок, уровень, `first_code`, серия на границе суток в Asia/Bishkek и после пропуска, `streak_3`, `no_hints_5`, `/stats`, `/achievements`, откат попытки без права UPDATE), `tests/appRole.test.ts` (права 008, начисление под ролью, откат 008). `npm test` 427, `typecheck`, `build` — 0. В одном из четырёх полных прогонов упал тест песочницы «нет доступа: setTimeout» через ~10 с (текст ошибки не снят; предположительно дочерний процесс не прислал `ready` за 10 с под параллельной нагрузкой — `gamification.test.ts` тоже запускает песочницу). Отдельно и в остальных прогонах — зелёный. Это не дефект кода B7; лимит старта и нагрузку тестов пересмотреть в B10.
- Supabase: на момент миграции пользователей 0 — пересчитывать старый XP не нужно. Пробный прогон Up 008 в `BEGIN … ROLLBACK` с `applyReward` под ролью, затем `npm run migrate` → `008_gamification`. Под `codequest_api`: урок 1 курса JS → XP 8 + 8 + 25, `first_lesson`, `first_code`, повтор → 0, `/stats` `{ xp: 41, todayXp: 41, streakCurrent: 1 }`, `/achievements` 6; тестовый пользователь удалён.

### B8. AI Mentor — ✅ выполнено 2026-12-03

**Файлы:** `plugins/ai.ts`, `services/mentor.service.ts`, `services/mentor.prompts.ts`, контроллер/роут/схема, `tests/mentor.test.ts` (AI-плагин мокается).

**Интерфейсы:**
- `POST /mentor/hint { exerciseId, code?, error? }` → `{ data: { hint, level: 1|2|3, disclaimer } }` — уровень растёт с числом запросов по заданию; уровень 3 — почти решение, но не код целиком. Пишет `hint_usage`.
- `POST /mentor/explain { topic? | lessonId? | code }` → объяснение простыми словами / по шагам.
- Для заданий `arena = true` → `403 MENTOR_DISABLED`.
- Модель: Claude (перед кодом свериться с документацией Claude API и взять актуальный id лёгкой модели). Системный промпт: русский, для новичка, не выдавать полное решение, контекст = условие + код + ошибка, **без** скрытых тестов и `answer`.
- Без `ANTHROPIC_API_KEY` или при ошибке API → заранее написанная подсказка из `exercises.options.hints` (демо не падает).

- [x] Тесты: hint пишет `hint_usage`; промпт не содержит `answer`; arena → 403; фоллбэк без ключа; 21-й запрос за минуту → 429.

**Выполнено (2026-12-03):**
- Контракт — docs/API.md, «AI Mentor»: `POST /mentor/hint { exerciseId, code?, error? }` → `{ hint, level, source: "ai" | "fallback", disclaimer }`; `POST /mentor/explain { lessonId?, topic?, code? }` (нужно хотя бы одно) → `{ explanation, source: "ai", disclaimer }`. Новые коды: `403 MENTOR_DISABLED`, `503 MENTOR_UNAVAILABLE`.
- **Модель — `claude-haiku-5-5`**, а не Opus 5.5 (по умолчанию в скилле `claude-api`): PLAN просит лёгкую модель, подсказка короткая, важна скорость. `max_tokens` 4096, `effort: "low"`, без temperature / thinking-параметров (модель их не принимает), таймаут 15 с, 1 повтор. `stop_reason` не `end_turn` или пустой текст → считается сбоем. В лог — только тип ошибки и HTTP-статус, без ключа и промпта.
- `plugins/ai.ts`: `AiClient { complete({ system, prompt }) }`; создаётся только в `index.ts` при заданном `ANTHROPIC_API_KEY` (пустое значение = не задан). `ApiConfig.ai` без значения по умолчанию — тесты передают поддельный клиент.
- Подсказка: в транзакции — задание (без `answer`) → доступ к уроку (`LESSON_LOCKED`) → arena → запись `hint_usage` → уровень = число запросов по заданию (1, 2, дальше 3). Запрос к Claude — **вне** транзакции. Контекст модели — условие, варианты, стартовый код, только открытые тесты, код и ошибка ученика; данные — в тегах, системный промпт говорит, что это не инструкции.
- **Поле `source`** — сверх плана: клиент видит, ответил AI или сработала заранее написанная подсказка.
- **Заранее написанные подсказки** — по 3 на каждое из 36 заданий (`seeds/hints.ts` → `exercises.options.hints`); если у задания их нет — общие по типу. Тест проверяет, что подсказки не содержат ответа (эталон, верный вариант, значения пропусков).
- **`/mentor/explain` без AI → `503 MENTOR_UNAVAILABLE`**: заранее написанного объяснения произвольной темы нет.
- Подсказка запрошена → бонус ×1,5 за задание пропадает (B7, `without_hint`), даже если AI не ответил: подсказка показана в любом случае. Колонка `submissions.used_hint` не используется — источник правды `hint_usage`.
- Rate limit — **20 в минуту на пользователя** (ключ — id из JWT, не IP), общий на `/mentor/*`, стоит после `requireAuth`.
- Миграция 009 (`009_hint_usage_insert.sql`): `INSERT (user_id, exercise_id)` на `hint_usage` + `self_insert`.
- Arena: проверка `403 MENTOR_DISABLED` есть и покрыта тестом, но в seed заданий с `arena = true` пока нет — B9.
- Тесты: `tests/mentor.test.ts` (15), `tests/ai.test.ts` (3: SDK с подменённым `fetch` — форма запроса, отказ, `max_tokens`, пустой ответ, 400), `env`, `seedContent` (подсказки), `appRole` (права 009, откат). `npm test` 449, `typecheck`, `build` — 0.
- Supabase: пробный прогон Up 009 в `BEGIN … ROLLBACK` (своя вставка — да; чужая, `created_at`, `UPDATE`, `DELETE` → `42501`; у ролей Data API прав нет), затем `npm run migrate` → `009_hint_usage_insert`, `npm run seed` (подсказки в `options.hints`). Под `codequest_api` без ключа: 4 подсказки к `code`-заданию урока 1 → уровни 1/2/3/3, `source: "fallback"`, текст совпадает с seed; закрытый урок → 403, explain → 503; после подсказок XP 10 (без бонуса), задание без подсказки — 8 (5 × 1,5); тестовый пользователь удалён.
- **Не проверено:** настоящий вызов Claude API — в `.env` нет `ANTHROPIC_API_KEY`. Проверено только через SDK с подменённым `fetch`. Перед демо: задать ключ, вызвать `/mentor/hint` и `/mentor/explain`, убедиться, что `source: "ai"`.

### B9. Проекты и Code Arena — ✅ выполнено 2026-12-03

**Файлы:** `services/projects.service.ts`, `services/arena.service.ts`, контроллеры/роуты, тесты.

- `GET /projects` (статус locked/available/completed по `required_module_id`), `GET /projects/:id`, `PATCH /projects/:id/checklist`, `POST /projects/:id/complete { code }` → прогон тестов проекта через sandbox, при успехе `completed` + XP + `project_done`.
- `GET /arena` → задания с `arena=true`; submit тот же; после решения — `GET /exercises/:id/review` с эталонным разбором (только если `passed` или ≥3 попытки).

- [x] **Из аудита B1:** колонка для сданного кода проекта — `user_projects.submitted_code text` (миграция 010).
- [x] **Из аудита B1:** Arena — **решено:** `lesson_id NULL` разрешён только для `arena = true` (`CHECK exercises_lesson_or_arena_check`, миграция 010). Скрытый урок отвергнут: его пришлось бы исключать из карты курса, прогресса и `LESSON_LOCKED`.
- [x] Тесты: проект закрыт до завершения модуля; complete с неверным кодом → не завершён; разбор недоступен до решения.

**Выполнено (2026-12-03):**
- Контракт — docs/API.md, «Мини-проекты» и «Code Arena». Новые коды: `403 PROJECT_LOCKED`, `403 REVIEW_LOCKED`.
- **Проекты.** Статус: `completed` → `locked` (не пройдены все уроки модуля `required_module_id`) → `in_progress` → `available`; начатый или завершённый проект обратно не закрывается. Закрытый проект можно открыть (`GET`), но не отмечать и не сдавать.
- **Как проверяется проект** (ТЗ: «требует уточнения») — **по тестам** в песочнице B6; чек-лист — памятка ученика, на завершение не влияет; `result_url` не используется. `PATCH /projects/:id/checklist` принимает массив отметок по всем пунктам (`{ done: boolean[] }`), длина сверяется с проектом.
- Сдача — как submit кода: проект и доступ → песочница **вне транзакции** → транзакция: строка `user_projects` (`insert … on conflict do nothing` + `select … for update`), затем `applyReward` (блокировка `user_stats`). Порядок блокировок: `user_projects` → `user_stats`.
- `submitted_code` — последний сданный код, а после завершения — только код успешной сдачи (неудачная попытка не портит портфолио). Портфолио по ТЗ — список `completed` в `GET /projects`; отдельной публичной страницы нет.
- XP проекта — `xp_reward` один раз (`xp_events`, `reason = 'project'`), без бонусов; успешная сдача засчитывает день серии. `project_done` выдаётся (`projects_completed` считает `user_projects`).
- Одна песочница на задания и проекты (`createApi`): общий лимит одновременных запусков и очередь. `runInSandbox` вынесен в `exercises.service.ts` и используется обоими сервисами.
- **Arena.** Задачи вне уроков (`lesson_id NULL`) открыты всем без прохождения курса; `GET /arena` — с `solved`, `attempts`, `reviewAvailable`. Submit — общий; `lessonCompleted` всегда `false`. Подсказок в Arena нет, поэтому XP всегда ×1,5 — **осознанно**, правило B7 не менялось. Разбор (`GET /exercises/:id/review`) — только для `arena`, после верной попытки или 3 попыток: эталон, `answer.explanation`, все тесты со скрытыми. У заданий уроков разбора нет (404) — их ответы по-прежнему не раскрываются.
- Seed: 4 задачи Arena (`seeds/arena.ts`: 3 `code` + 1 `fix_bug`, у каждой открытые и скрытые тесты и разбор). Проекты не менялись.
- Миграция 010 (`010_projects_arena.sql`): `exercises.lesson_id` nullable + `CHECK`, `user_projects.submitted_code`, права `codequest_app` на `user_projects` (SELECT / INSERT по колонкам, UPDATE `status, checklist_state, submitted_code, completed_at`, без DELETE) + `self_select` / `self_insert` / `self_update`. Down задачи Arena не удаляет: при их наличии `SET NOT NULL` упадёт — данные не теряются молча.
- Тесты: `tests/projects.test.ts` (13), `tests/arena.test.ts` (8), `appRole` (права 010, своя/чужая строка, CHECK, откат 010), `seed` / `seedContent` / `sandbox` (задачи Arena и проекты через настоящую песочницу).
- **Не применено на Supabase** (по указанию — без деплоя): миграция 010 и seed Arena. Проверен только пробный прогон Up 010 в `BEGIN … ROLLBACK` на Supabase: задание без урока и без `arena` → `23514`, задача Arena без урока вставляется; под `codequest_app` своя строка `user_projects` создаётся, блокируется (`for update`) и обновляется; чужая вставка, `DELETE`, чтение `result_url` → `42501`, чужой `UPDATE` — 0 строк; у ролей Data API прав нет; после ROLLBACK следов нет. **Применить перед демо:** `npm run migrate`, затем `npm run seed`.

### B10. Документация API и деплой backend — код ✅ 2026-12-03, Supabase ✅, Render — не создан

- [x] `docs/API.md` — все эндпоинты, тела, коды ошибок (контракт для web и Flutter); «Запланировано» пуст. `swagger-ui-express` не добавлялся (опционально; контракт — API.md).
- [x] `helmet`, `trust proxy` (Render) — сделано: `helmet()` после CORS; `TRUST_PROXY` (число хопов 0–10, обязательна в production, `true` не принимается). Значение для Render — `1`: **проверить при деплое** по документации Render и `npm run smoke`. **`trust proxy` обязателен:** без него rate limit на `/auth/*` видит IP прокси Render, и все пользователи делят один счётчик (10 попыток в минуту на всех). Значение — число прокси-хопов Render (проверить по документации), не `true`.
- [ ] **CORS — только проверка production-конфигурации** (реализация — B1, проверка с auth — B2):
  - в Render `CORS_ORIGINS` = точный production-домен Vercel (и собственный домен, если есть); `localhost` — только если команда сознательно оставляет его для отладки;
  - preview-деплои Vercel имеют меняющиеся URL и **не** разрешены (wildcard запрещён); если preview нужен для демо — добавить его конкретный URL;
  - `curl -i -X OPTIONS <API_URL>/auth/login -H "Origin: <vercel-домен>" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"` → 204 и `Access-Control-Allow-Origin: <vercel-домен>`;
  - тот же запрос с `Origin: https://example.com` → без `Access-Control-Allow-Origin`;
  - в браузере на production URL фронта: логин и загрузка курса без CORS-ошибок в консоли.
- [ ] Render: переменные — `APP_DATABASE_URL` (роль `codequest_api`, обязательна в production), `JWT_SECRET`, `CORS_ORIGINS`; `DATABASE_URL` (владелец) нужна только для `npm run migrate` / `seed`.
- [ ] Render: build `npm ci && npm run build`, start `npm start`, health-check `/health`. Миграции — **отдельно**, не при каждом старте API: Pre-Deploy Command `npm run migrate` (проверить доступность этой настройки на выбранном тарифе Render; иначе — запуск `npm run migrate` вручную с машины разработчика против production `DATABASE_URL`). Seed production — вручную `npm run seed` (нужны devDependencies: `tsx`).
- [x] Закрепить версию Node в `package.json` → `engines` — `>=22.18.0` (исправлено после проверки в Docker: на 22.13 нет удаления типов без флага). Осталось при деплое: та же версия на Render и `tests/sandbox.test.ts` на Linux. Было: (из B0: dev-скрипт требует Node 22.9+, проверено на 25.2; с B6 песочнице нужны `--permission`, `vm.constants.DONT_CONTEXTIFY` и удаление типов у `.ts` — проверить минимальную версию) и выставить ту же версию на Render. Прогнать `tests/sandbox.test.ts` на Linux.
- [ ] **Supabase — какое подключение:**
  - `npm run migrate` — **прямое подключение** (`db.<ref>.supabase.co:5432`, по умолчанию только IPv6) или **session pooler** (`<region>.pooler.supabase.com:5432`, есть IPv4). **Не** transaction pooler (порт `6543`): node-pg-migrate держит advisory lock и транзакцию на всю сессию.
  - API на Render — тоже session pooler (у Render нет исходящего IPv6). Проверить вживую.
  - Все команды подключаются одной ролью `postgres`: она становится владельцем таблиц, и RLS к ней не применяется.
- [x] **Supabase — проверить RLS и права на настоящем проекте** после `npm run migrate` (2026-12-03, результаты — B2.1; запрос к REST API с anon-ключом не делался — вместо него проверено `SET ROLE anon` → `42501`):
  - `select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity` → только `pgmigrations`;
  - `select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')` → пусто;
  - запрос к `https://<ref>.supabase.co/rest/v1/users` с anon-ключом → ошибка, а не данные.
  - Если права вернулись на новые таблицы — добавить в миграцию явный `REVOKE` и для них.
- [ ] Supabase: SSL в коде не настраивается — режим задаётся параметром `sslmode` в `DATABASE_URL` (драйвер `pg`). **Проверено 2026-12-03:** `verify-full` / `require` → `SELF_SIGNED_CERT_IN_CHAIN`; работает `sslmode=require&uselibpqcompat=true` (шифрование без проверки сертификата, так сейчас в `.env`). Осталось: скачать CA Supabase (Dashboard → Settings → Database → SSL) и перейти на `sslmode=verify-full&sslrootcert=<путь>` локально и на Render.
- [ ] **Проверить** холодный старт бесплатного Render (засыпает после простоя): либо платный инстанс на время демо, либо внешний ping `/health` раз в 10 мин — критерий 9 «без ручного запуска».
- [x] Smoke-скрипт `scripts/smoke.ts` (`npm run smoke -- <api> [<frontend>]`): health → CORS preflight (свой / чужой origin) → register → login → courses → submit code → stats → progress / achievements / projects / arena → mentor hint. Проверен тестом против настоящего HTTP-сервера на PGlite (`tests/smoke.test.ts`). **Против production не запускался** — деплоя нет.

### После B10 — аудит, Supabase 010, наставник без отказов (2026-12-03)

- **Аудит по ТЗ:** `GET /lessons/:id` отдаёт `exercises[].solved` — фронтенд после перезагрузки видит решённые задания (PR #10).
- **Supabase:** пробный прогон 010 в `BEGIN … ROLLBACK` → `npm run migrate` (`010_projects_arena`) → `npm run seed` (4 задачи Arena, 3 проекта). Под `codequest_api`: `/arena` — 4 задачи, верное решение → passed, XP 23 (15 × 1,5); разбор после решения — 200, без решения — `403 REVIEW_LOCKED`; подсказка в Arena — `403 MENTOR_DISABLED`; `/projects` — 3 закрытых проекта; `solved` после решения — `true,false,false`; тестовый пользователь удалён. Откат 010 теперь невозможен без удаления задач Arena — так задумано.
- **AI-наставник всегда отвечает:** офлайн-режим вместо `503` (`services/mentor.offline.ts`), `POST /mentor/chat` (диалог, история от клиента до 10 реплик, контекст — задание или урок), отдельный лог ошибки настройки Claude API, `npm run smoke -- … --require-ai`.
- **Linux (Docker):** на `node:22.13` упали 62 теста песочницы — Node 22.13 не исполняет `.ts` без флага → `engines` поднят до `>=22.18.0`, на Render — 22.23.5 (последняя 22.x). На `node:22.23.5`: `npm ci`, `typecheck`, `build`, `npm test` — **512 из 512** (2 CPU, файлы по очереди). При 0,5 CPU с параллельными файлами vitest 10 тестов песочницы падают по таймауту — нехватка CPU в тестах, не ошибка. Собранная песочница (`dist`, как в production): 0,1 CPU (бесплатный Render) — проверка 0,5–2,3 с, 3 одновременно — ~3 с; 0,5 CPU — < 0,1 с.
- `render.yaml` (Blueprint): Node 22.23.5, free, Singapore (ближайший к Supabase в Токио), `JWT_SECRET` генерирует Render, секреты — `sync: false`.
- **Осталось (нужен владелец аккаунтов):** создать Blueprint на Render, задать `ANTHROPIC_API_KEY` (локально и на Render), `DEMO_USER_PASSWORD` и `npm run seed` для демо-аккаунта, сменить пароль БД до ввода `APP_DATABASE_URL` на Render, `npm run smoke -- <api> <frontend> --require-ai`.

### Несколько бесплатных AI с переключением (2026-12-03)

- `plugins/aiProviders.ts`: Groq (`openai/gpt-oss-120b`) и Gemini (`gemini-3.5-flash-lite`) через OpenAI-совместимый Chat Completions; адреса, заголовки и поля сверены с docs Groq и Google AI Studio. Модели меняются через `GROQ_MODEL` / `GEMINI_MODEL`.
- `createAiChain`: Groq → Gemini → Claude → офлайн. Лимит (`429`) — пауза по `retry-after` (иначе 60 с), неверный ключ / модель — 10 мин, сбой / таймаут (8 с) — 30 с; пока провайдер на паузе, его не вызывают — ответ без ожидания таймаута.
- **Не проверено:** настоящие вызовы Groq и Gemini (ключей нет), качество ответов моделей на русском, точные бесплатные лимиты (Google их не публикует, у Groq страницы расходятся).
- **Gemini free:** Google использует запросы бесплатного тарифа для улучшения своих продуктов.

### B11. Три языка: кыргызский, русский, английский — ✅ код и тесты 2026-12-04, Supabase — не применено

**Цель:** API отвечает на языке ученика: `ky`, `ru` (по умолчанию и запасной), `en`. Контракт — docs/API.md, «Язык ответов».

- [x] Язык запроса — `Accept-Language` (`q`, регион, первый известный язык; иначе `ru`), `middlewares/locale.ts` → `req.locale`; в ответе `Content-Language` и `Vary: Accept-Language`. `profile.locale` язык ответов не меняет: это настройка для клиента.
- [x] Ошибки: `AppError` хранит сообщение на трёх языках (`src/i18n/messages.ts`), `errorHandler` выбирает по запросу. zod — локали `ru` / `en` из пакета и своя кыргызская (`src/i18n/zod.ts`); свои сообщения схем — ключи `i18n:<key>`.
- [x] Контент: миграция 011 — `translations jsonb` у courses, modules, lessons, exercises, achievements, projects (`{ ky: {...}, en: {...} }`, русский — в основных колонках); `CHECK (locale in ('ky','ru','en'))` и `GRANT UPDATE (locale)` на `user_profiles`. Чтение — `trText` / `trList` (`src/i18n/content.ts`): пустой перевод или список другой длины → русский.
- [x] Переводы сидов — `seeds/i18n/{ky,en}/` (курс, подсказки, Arena, достижения, проекты); seed пишет `translations`.
- [x] Имена тестов переводятся по номеру только в ответе; песочница и `submissions.result` получают исходные тесты. Код, ожидаемые значения, `slug`, коды ошибок не переводятся.
- [x] Наставник: языковое правило в системном промпте (`LANGUAGE_RULES`), офлайн-ответы, подсказки и `disclaimer` — на трёх языках.
- [x] `PATCH /auth/me` принимает `locale` (`ky | ru | en`).
- [x] Тесты: `tests/i18nContent.test.ts` (полнота переводов, длины списков, код и русские ожидаемые значения в условии, подсказки без ответа, смешанные слова), `tests/i18n.test.ts` (разбор заголовка, заголовки ответа, контент, запасной `ru`, утечка лишних полей `translations`, ошибки на трёх языках, `PATCH /auth/me`, наставник офлайн и с поддельным AI); откат 011 — `tests/appRole.test.ts`. `npm test` — 611, `typecheck`, `build` — 0.
- **Не проверено:** живой AI на `ky` / `en`; Supabase (миграция 011 и seed не применены); кыргызский текст не вычитан носителем.
- **Применение в проде:** сначала `select distinct locale from user_profiles` (значение вне ky/ru/en уронит CHECK) → `npm run migrate` (011) → `npm run seed` → деплой кода. Старый код с новой схемой работает: колонки с `DEFAULT '{}'`.
- **Осталось русским:** сообщения песочницы о лимитах («Результат слишком большой», «Недостаточно памяти…»); ожидаемые строки ответов (`"ноль"`, `"Привет, …!"`, сообщения Quiz Game) — в условиях на всех языках, их сравнивает проверка.

### Открытые вопросы backend

- ~~CORS запланирован только в B10~~ — **решено 2026-12-02:** реализация в B1, проверка с авторизацией и preflight в B2, в B10 только проверка production-конфигурации.
- **Flutter Web** (если когда-нибудь появится) шлёт `Origin` как обычный браузер — его домен придётся добавить в `CORS_ORIGINS`. Нативные Flutter-приложения `Origin` не шлют, CORS их не касается.
- ~~**`npm audit`: 2 уязвимости moderate**~~ — **решено 2026-12-02 (B1.2) через `overrides`**. Было:
  - `glob@13.0.7` — GHSA-qxr8-q827-836c (ignore-шаблоны без лимита `braceExpandMax`, уязвимы `>=13.0.5 <=14.0.5`);
  - `minimatch@10.2.6` — GHSA-g3hv-75wg-m249 (DoS, `<11.0.1`) и GHSA-c859-jr93-m5j4 (`escape()`, `<=11.0.7`).

  Оба пакета — транзитивно через `node-pg-migrate@9.0.0` (последняя версия), который требует `glob ~13.0.0`; в ветках 13.x / 10.x исправлений нет. Теперь `overrides` поднимают их до `glob@14.0.7` / `minimatch@11.0.10`, `npm audit` → 0. `npm audit fix` не запускался.

  **Что помнить:** это мажорные версии вне диапазона, который объявляет node-pg-migrate. Совместимость подтверждена тестами и CLI `up` / `down`. node-pg-migrate вызывает `glob` только с `--use-glob`, которую мы не используем. При обновлении `node-pg-migrate` проверить, нужны ли ещё overrides, и убрать их, если новая версия сама требует исправленный glob.
- **Остальное из аудита B1 (Low, не исправлялось):**
  - `position` не уникален внутри родителя;
  - `updated_at` без триггеров (обновлять в SQL сервисов);
  - seed CLI в production требует `CORS_ORIGINS` (из-за общего `parseEnv`);
  - `password_hash NOT NULL` — вход только по паролю, OAuth не в MVP;
  - `user_profiles.timezone` проверять в zod (B2);
  - в `lessons` нет «типа урока / критериев завершения» из раздела 5 ТЗ — сейчас урок завершается по заданиям (B5).
- **`npm audit` после B8: 2 уязвимости moderate** — `@stablelib/ed25519@1.0.3` (GHSA-x3ff-w252-2g7j) через `@anthropic-ai/sdk@1.16.0` → `standardwebhooks@1.4.1`. Код проверки подписей вебхуков API не вызывает. `npm audit fix` не запускался; решить в B10 (override `@stablelib/ed25519` с проверкой тестами или обновление SDK).
- **Тесты на настоящем PostgreSQL**: по умолчанию — PGlite. Перед деплоем стоит один раз прогнать `npm test` с `TEST_DATABASE_URL` на локальном PostgreSQL / отдельной тестовой базе.

---

## Этап 2 — Web (после backend)

Отдельный репозиторий `frontend`, свой план — `frontend/docs/PLAN.md`. По порядку Must → Should: Landing → Auth → Dashboard → Learning Path → Lesson (+ задания всех типов) → Code Editor (Monaco/CodeMirror) → AI Mentor панель → Achievements → Projects → Profile → Arena. Правила папок — в `frontend/AGENTS.md` (`app/` тонкий, вёрстка в `components/pages/<Page>/`, HTTP-клиент и функции запросов в `lib/api/`, React-хуки с состоянием запросов в `hooks/`). Деплой на Vercel, `NEXT_PUBLIC_API_URL`.

## Этап 3 — Flutter (Could have)

Минимальный рабочий клиент: login → список уроков → урок с quiz-заданием → прогресс/XP. Тот же REST + Bearer.

## Этап 4 — Подготовка демо

- [ ] Сценарий 3–4 мин по критериям 1–7 на demo-аккаунте, заготовленный «плохой» код для показа ошибки и подсказки.
- [ ] Второй demo-аккаунт с уже набранным прогрессом (streak, достижения) — чтобы Dashboard выглядел «живым».
- [ ] Прогон за день и за час до демо: CORS, URL API, миграции, сиды, AI-ключ, Render не спит.
- [ ] Запасной план: видео-запись сценария; фоллбэк-подсказки, если AI недоступен.
- [ ] Слайд архитектуры + ограничения MVP (один язык, sandbox на `vm`+процесс, Flutter урезан).

---

## Что можно добавить сверх ТЗ (не Must)

1. **«Объясни мою ошибку»** — при `failed`/`error` кнопка, которая отправляет в Mentor код + упавший тест. Самая сильная «вау»-фишка для демо, почти бесплатна поверх B8.
2. **Пошаговая визуализация выполнения** (трассировка переменных по строкам) для простых заданий — сильно закрывает «понять ошибку».
3. **Повторение (spaced repetition)**: Dashboard предлагает 2 задания из уроков, где было много попыток.
4. **Персонаж-маскот** с репликами по прогрессу (выбор персонажа уже есть в профиле по ТЗ).
5. **Публичный профиль-портфолио** `/u/:id` со списком проектов и достижений (ТЗ упоминает портфолио).
6. **Режим учителя / класса** — для школ (хорошо продаёт идею жюри, но только как слайд).
7. **Админка (сделано 2026-12-05, MVP)** — роль `admin`, `/admin/*`, миграция 012 (см. API.md «Админка», AGENTS.md). На Supabase не применена.

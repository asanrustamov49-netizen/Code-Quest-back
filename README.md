# CodeQuest API

**CodeQuest** — веб- и мобильная игровая образовательная платформа для новичков в программировании: короткие интерактивные уроки, практические задачи с автоматической проверкой, игровые механики (XP, уровни, streak, достижения), AI-наставник и мини-проекты.

> Изучил → попробовал → написал код → проверил → понял ошибку → применил в проекте.

Полное техническое задание — [docs/PROJECT_SPEC.md](docs/PROJECT_SPEC.md).

## Назначение backend

Этот репозиторий — **единственная точка доступа к данным** CodeQuest. Web-клиент (Next.js, отдельный репозиторий `frontend`) и будущий Flutter-клиент работают только через этот REST API и не подключаются к базе напрямую.

Backend отвечает за:
- авторизацию и проверку прав;
- бизнес-логику обучения: курсы, открытие уроков, проверку заданий, прогресс;
- геймификацию;
- безопасный запуск кода пользователя (вне процесса API);
- AI Mentor;
- хранение данных в PostgreSQL.

### Что уже работает и что запланировано

| Статус | Что |
|---|---|
| ✅ Реализовано (B0–B10, кроме деплоя на Render) | регистрация, вход, `GET`/`PATCH /auth/me` (JWT, bcrypt, rate limit), демо-аккаунт; `GET /health` (с проверкой БД, `503` при недоступной), единый формат ошибок, валидация запросов, CORS по allowlist; схема PostgreSQL (миграции 001–008, RLS, роль приложения); учебный контент (seed): курс «JavaScript с нуля» — 4 модуля, 12 уроков, 36 заданий всех 6 типов; 6 достижений, 3 мини-проекта; курсы и карта прогресса (B3); уроки и проверка заданий (B4); прогресс и завершение уроков (B5); проверка кода в песочнице (B6); XP, уровни, серия занятий, дневная цель и достижения — `GET /stats`, `GET /achievements` (B7); AI-наставник — подсказки, объяснения и чат, работает и без ключа Claude API в офлайн-режиме (B8 и после B10); мини-проекты и Code Arena (B9); helmet, `TRUST_PROXY`, smoke-скрипт, `render.yaml` (B10). На Supabase применены миграции 001–010 и seed |
| ⏳ Осталось | создать сервис на Render, задать ключ Claude API, smoke против production |

 Порядок работ — [docs/PLAN.md](docs/PLAN.md), действующий контракт — [docs/API.md](docs/API.md).

## Стек

| Часть | Технология |
|---|---|
| Runtime / язык | Node.js, TypeScript 7 |
| HTTP | Express 5, `cors`, `helmet` (заголовки безопасности) |
| Валидация | zod 4 |
| БД | PostgreSQL (хостинг — Supabase, только как БД), драйвер `pg`, миграции `node-pg-migrate` (SQL-файлы) |
| AI-наставник | Claude API, `@anthropic-ai/sdk` (модель `claude-haiku-5-5`, необязательно) |
| Тесты | vitest, supertest, PGlite (PostgreSQL в WASM) |
| Деплой | Render (API), Supabase (БД) |

Точные версии — в [AGENTS.md](AGENTS.md#стек).

## Архитектура

```
Next.js (Vercel) / Flutter ──HTTPS REST──▶ CodeQuest API (Render) ──▶ PostgreSQL (Supabase)
```

Поток запроса внутри API: `routes → middlewares → controllers → services → plugins (db / ai / sandbox)`.

```
src/
├── index.ts         точка входа: env → пул БД → проверка БД → createApi → listen
├── createApi.ts     сборка Express-приложения (используют и тесты)
├── config/          проверка переменных окружения (zod)
├── routes/          маршруты по доменам
├── middlewares/     cors, errorHandler, notFound, validate
├── controllers/     разбор запроса и ответ { data }
├── services/        бизнес-логика и SQL (с B2)
├── plugins/         db (пул PostgreSQL), logger; позже ai, sandbox
└── utils/           AppError
migrations/          SQL-миграции
seeds/               учебный контент
scripts/             служебные CLI-проверки
tests/               интеграционные тесты
```

Правила папок и архитектурные решения — [AGENTS.md](AGENTS.md).

## Требования

- Node.js **22.18+** (`engines` в `package.json`). Почему: `--env-file-if-exists` — с 22.9, `vm.constants.DONT_CONTEXTIFY` — с 22.8, `--permission` без пометки experimental — с 22.13, а в dev/тестах песочница исполняет `runner.ts` встроенным удалением типов — в Node 22 без флага только с 22.18 (на 22.13 проверено в Docker: `SyntaxError`, все тесты песочницы падают). Production исполняет собранный `runner.js`. Проверено: Windows — Node 25.2, Linux (Docker) — Node 22.23.5 (на Render — та же, `render.yaml`).
- npm
- PostgreSQL — для запуска API (локальный сервер или Supabase). **Для тестов не нужен**: они поднимают PostgreSQL в WASM (PGlite).

## Запуск локально

1. Создайте `.env`:

```bash
# PowerShell
Copy-Item .env.example .env

# Git Bash / macOS / Linux
cp .env.example .env
```

2. Впишите в `.env` свою `DATABASE_URL` (база должна существовать, например созданная `createdb codequest`).

3. Установите зависимости, создайте схему и заполните контент:

```bash
npm install
npm run migrate     # создать таблицы
npm run seed        # курс JS, достижения, проекты
npm run dev         # http://localhost:4000
```

Проверка:

```bash
curl http://localhost:4000/health
# {"data":{"status":"ok"}}
```

Если база недоступна, API не стартует и пишет причину, например: `Нет подключения к PostgreSQL: сервер 127.0.0.1:5432 не принимает подключения — проверьте, что PostgreSQL запущен и DATABASE_URL верна`.

## Команды

| Команда | Что делает |
|---|---|
| `npm run dev` | dev-сервер с перезапуском (`tsx watch`), читает `.env` |
| `npm test` | все тесты один раз (`vitest run`); PostgreSQL поднимается автоматически (PGlite) |
| `npm run test:watch` | тесты в режиме наблюдения |
| `npm run typecheck` | проверка типов `src/`, `tests/`, `seeds/`, `scripts/` |
| `npm run build` | сборка `src/` в `dist/` |
| `npm start` | запуск собранного `dist/index.js`; `.env` **не** читает |
| `npm run migrate` | применить новые миграции; повторный запуск ничего не делает |
| `npm run migrate:down` | откатить последнюю миграцию (**удаляет таблицы и данные** этой миграции). Отказывается работать при `NODE_ENV=production` или если `DATABASE_URL` указывает на Supabase — см. ниже |
| `npm run seed` | записать учебный контент; можно запускать повторно — дублей не будет |

Миграции и seed **не** выполняются автоматически при старте API.

**Защита отката.** Перед `migrate:down` запускается `scripts/migrateDownGuard.ts`. Он **не подключается к базе**, а только смотрит `NODE_ENV` и `DATABASE_URL`: сначала в окружении команды, затем в `.env` — так же, как их увидит node-pg-migrate.

- Откат **запрещён по умолчанию**, если `NODE_ENV=production` или хост в `DATABASE_URL` — `*.supabase.co` / `*.supabase.com`. Команда завершается с кодом 1, node-pg-migrate не запускается.
- Разрешение только **явное и временное**: `ALLOW_PRODUCTION_MIGRATE_DOWN=yes` в окружении одной команды. Скрипт выводит предупреждение `ВНИМАНИЕ`.
- Флаг **из `.env` не принимается**. Если `ALLOW_PRODUCTION_MIGRATE_DOWN` записан в `.env` (с любым значением), откат отменяется даже для локальной базы — удалите строку. Так разрешение не может стать постоянным. В `.env.example` флага нет и не будет.
- API этот флаг не читает, в `src/config/env.ts` его нет.

```bash
# Git Bash / macOS / Linux — флаг живёт только в этой команде
ALLOW_PRODUCTION_MIGRATE_DOWN=yes npm run migrate:down
```

```powershell
# PowerShell — задать, выполнить и сразу убрать из сессии
$env:ALLOW_PRODUCTION_MIGRATE_DOWN = "yes"; npm run migrate:down; Remove-Item Env:ALLOW_PRODUCTION_MIGRATE_DOWN
```

**Что делает повторный seed.** Upsert по `slug` / `code`:
- поля существующих курсов, модулей, уроков, заданий, достижений и проектов **перезаписываются** значениями из `seeds/` (ручные правки контента в БД теряются);
- курс снова **публикуется** (`is_published = true`);
- записи, которые убрали из `seeds/`, в БД **остаются** — seed ничего не удаляет;
- пользовательские таблицы (пользователи, попытки, прогресс, XP) seed не трогает — **кроме демо-аккаунта** `demo@codequest.dev`, если задан `DEMO_USER_PASSWORD`: он создаётся (вместе с профилем и статистикой) или у него обновляется только хеш пароля, если пароль сменился; id и прогресс сохраняются. Без `DEMO_USER_PASSWORD` демо-аккаунт пропускается. Так же, по `ADMIN_USER_PASSWORD`, создаётся администратор `admin@codequest.dev` (роль `admin`, миграция 012) — единственный способ получить роль.

## Переменные окружения

Проверяются zod в `src/config/env.ts`; при неверном значении API и `npm run seed` не стартуют и называют переменную. `npm run seed` читает только `DATABASE_URL`, `DEMO_USER_PASSWORD` и `ADMIN_USER_PASSWORD` (JWT ему не нужен), `npm run migrate` — только `DATABASE_URL`.

| Переменная | Обязательна | По умолчанию | Назначение |
|---|---|---|---|
| `DATABASE_URL` | для migrate / seed — да; для API — если нет `APP_DATABASE_URL` | — | строка подключения **владельца таблиц** (миграции, seed): `postgres://user:password@host:5432/dbname`. SSL — параметром `?sslmode=…` в самой строке |
| `APP_DATABASE_URL` | в production — да | `DATABASE_URL` (только вне production) | подключение **API** LOGIN-ролью приложения `codequest_api` (см. «Роль приложения на Supabase»). На Supabase логин — `codequest_api.<ref>` |
| `NODE_ENV` | нет | `development` | `development` / `test` / `production` |
| `PORT` | нет | `4000` | порт API |
| `CORS_ORIGINS` | в production — да | `http://localhost:3000` (только вне production) | разрешённые origins фронтенда через запятую: `http://localhost:3000,https://codequest.vercel.app` |
| `JWT_SECRET` | да (для API) | — | секрет подписи JWT (HS256), от 32 символов. Смена секрета разлогинивает всех |
| `JWT_EXPIRES_IN` | нет | `7d` | срок жизни токена: число + `s`/`m`/`h`/`d` (`15m`, `12h`, `7d`) |
| `DEMO_USER_PASSWORD` | нет (только `npm run seed`) | — | пароль демо-аккаунта `demo@codequest.dev`, от 8 символов; пусто — аккаунт не создаётся |
| `ADMIN_USER_PASSWORD` | нет (только `npm run seed`) | — | пароль администратора `admin@codequest.dev` (доступ к `/admin/*`), от 8 символов; пусто — не создаётся |
| `TRUST_PROXY` | в production — да | `0` (вне production) | число прокси перед API (Express `trust proxy`, 0–10): IP клиента для rate limit берётся из `X-Forwarded-For`. На Render — `1`. `true` не принимается: с ним клиент подделал бы IP заголовком |
| `GROQ_API_KEY` | нет | — | ключ Groq (бесплатный план) — первый в цепочке наставника, самый быстрый. Модель `openai/gpt-oss-120b` (`GROQ_MODEL` — заменить) |
| `GEMINI_API_KEY` | нет | — | ключ Gemini (бесплатный тариф Google AI Studio) — второй в цепочке. Модель `gemini-3.5-flash-lite` (`GEMINI_MODEL` — заменить). **На бесплатном тарифе Google использует запросы для улучшения своих продуктов** |
| `ANTHROPIC_API_KEY` | нет | — | ключ Claude API (платный) — последний в цепочке, модель `claude-haiku-5-5`. Нет ни одного ключа AI — наставник работает в офлайн-режиме (`source: "fallback"`). Ключи не логируются |

**CORS:** разрешены только точные origins из `CORS_ORIGINS`, без `*` и без credentials (авторизация — Bearer-токен, не cookies). Origin пишется без пути, query, `#` и без `/` в конце — иначе приложение не стартует. Preview-домены Vercel автоматически **не** разрешаются.

Только для команды `migrate:down`: `ALLOW_PRODUCTION_MIGRATE_DOWN=yes` — временное разрешение отката production-базы. Задаётся только в окружении одной команды: из `.env` не принимается, и если найден там, откат блокируется. API её не читает. См. «Защита отката» выше.

Только для тестов: `TEST_DATABASE_URL` — прогнать тесты на настоящем PostgreSQL вместо PGlite. **Схема `public` в этой базе удаляется**, поэтому имя базы должно содержать `test` (например, `codequest_test`).

## Авторизация

- `POST /auth/register`, `POST /auth/login` → `{ token, user }`; `GET /auth/me`, `PATCH /auth/me` — с заголовком `Authorization: Bearer <token>`. Контракт — [docs/API.md](docs/API.md).
- Пароли — bcrypt (`bcryptjs`, стоимость 10). bcrypt учитывает только 72 байта, поэтому пароль длиннее 72 байт UTF-8 отклоняется (≈36 символов кириллицы).
- JWT HS256, в токене только `sub` = id пользователя; алгоритм при проверке зафиксирован. Refresh-токена и серверного выхода нет: выход — удаление токена на клиенте.
- Неверный пароль и неизвестный email дают одинаковый `401 INVALID_CREDENTIALS`; для неизвестного email тоже выполняется сравнение bcrypt, чтобы время ответа не выдавало зарегистрированные адреса.
- Rate limit: 10 запросов в минуту с IP, общий счётчик на register + login, в памяти процесса. За прокси Render IP клиента берётся из `X-Forwarded-For` по `TRUST_PROXY` (в production обязательна): без неё все клиенты делили бы один счётчик.

## База данных

- Схема — [migrations/001_init.sql](migrations/001_init.sql): пользователи и профили, курсы → модули → уроки → задания, попытки, прогресс, статистика, достижения, проекты, использование подсказок.
- Защита и индексы — [migrations/002_security_indexes.sql](migrations/002_security_indexes.sql): RLS на всех таблицах, отзыв прав у ролей Supabase Data API, индексы для внешних ключей.
- Seed — [seeds/](seeds/): курс «JavaScript с нуля» (4 модуля × 3 урока, 36 заданий всех 6 типов из ТЗ), 4 задачи Code Arena (вне уроков, с разбором), 6 достижений, 3 мини-проекта (Quiz Game, To-Do List, Expense Tracker). Демо-аккаунт — [seeds/demo-user.ts](seeds/demo-user.ts), создаётся при заданном `DEMO_USER_PASSWORD`.

### Supabase: подключение и RLS

- **Миграции** — только через **прямое подключение** (`db.<ref>.supabase.co:5432`, по умолчанию IPv6) или **session pooler** (`<region>.pooler.supabase.com:5432`). Transaction pooler (порт `6543`) не подходит: node-pg-migrate держит блокировку и транзакцию на всю сессию.
- **Supabase Data API (PostgREST) мы не используем.** Frontend и Flutter работают только через этот API и не получают ни строку подключения, ни ключи Supabase (`anon`, `service_role`).

**Стратегия RLS (миграция 003, с 2026-12-03):**
- **Две роли.** Миграции и seed работают **владельцем таблиц** (`DATABASE_URL`, на Supabase — `postgres`). API работает ролью приложения `codequest_app`: в production подключается LOGIN-ролью `codequest_api` (член `codequest_app`) по `APP_DATABASE_URL`.
- **Каждая транзакция API** (`db.withUserContext(userId, fn)`) первым запросом выполняет `set_config('role', 'codequest_app', true)` и `set_config('app.user_id', <id из JWT>, true)` — только на эту транзакцию. Поэтому RLS действует, даже если API подключён строкой владельца (локальная разработка): `codequest_app` не владелец и без `BYPASSRLS`. `FORCE` не нужен и не включён.
- **Политики только для `codequest_app`:** пользователь видит и меняет только свои `users` / `user_profiles` / `user_stats`; контент — только чтение. Остальные таблицы (`submissions`, прогресс, достижения, проекты, подсказки) роли пока **закрыты** — права и политики добавляют миграции их эндпоинтов. Для остальных ролей RLS без политик скрывает все строки.
- **`password_hash`** роль приложения не читает: вход — через `SECURITY DEFINER`-функцию `auth_user_by_email(email)` (вызывать может только `codequest_app`).
- Политика на `app.user_id` защищает от ошибок в коде API, а **не** от утечки пароля роли (подключившийся ею может сам выставить `app.user_id`). От утечки защищает то, что у `codequest_api` нет прав владельца: ни DDL, ни чужих таблиц, ни `pgmigrations`.
- У ролей `anon`, `authenticated`, `service_role` отозваны все права на таблицы и последовательности `public` и права по умолчанию на будущие объекты.
- Каждая новая таблица создаётся с `ENABLE ROW LEVEL SECURITY` в той же миграции — это проверяет `tests/security.test.ts`.
- Откат 003 убирает политики, права и функцию, но **не удаляет роли** `codequest_app` / `codequest_api` — роли общие для всего сервера.
- **Проверено на настоящем Supabase (2026-12-03, проект Code-Quest):** миграции 001–003 и seed применены через session pooler; RLS на 14 таблицах; у `anon` / `authenticated` / `service_role` нет прав (`42501`), функцию входа они вызвать не могут. `codequest_api` входит через pooler (`codequest_api.<ref>`), не читает `password_hash` и `pgmigrations`, не выполняет DDL и не меняет контент (`42501`). API под `codequest_api`: health, register, повторный email (409), login, me, PATCH — работают. Подробности — [docs/PLAN.md](docs/PLAN.md), B2.1.
- **SSL с Supabase:** `?sslmode=require&uselibpqcompat=true` — шифрует, но сертификат не проверяет (CA Supabase нет в Node; `verify-full` даёт `SELF_SIGNED_CERT_IN_CHAIN`). Для проверки сертификата — скачать CA в Dashboard → Settings → Database и указать `sslmode=verify-full&sslrootcert=<путь>`.
- **`TEST_DATABASE_URL` никогда не направлять на рабочий проект Supabase:** тесты удаляют и пересоздают схему `public`.

## Зависимости

- **Runtime:** `express` 5, `zod` 4, `pg`, `cors`, `node-pg-migrate`, `jsonwebtoken`, `bcryptjs`, `express-rate-limit`, `@anthropic-ai/sdk` (B8), `helmet` (B10), `swagger-ui-express` (Swagger UI на `/docs`).
- **Dev:** `typescript` 7, `tsx`, `vitest`, `supertest`, `@electric-sql/pglite` + `@electric-sql/pglite-socket` (PostgreSQL для тестов), `@types/*`.
- **`overrides`** в `package.json`: `glob ^14.0.7`, `minimatch ^11.0.10`. Это транзитивные зависимости `node-pg-migrate@9`, который сам объявляет `glob ~13.0.0`; в ветках 13.x / 10.x нет исправлений для GHSA-qxr8-q827-836c, GHSA-g3hv-75wg-m249 и GHSA-c859-jr93-m5j4. С overrides `npm audit` показывал 0 уязвимостей (до B8); тесты и миграции up/down проверены. При обновлении `node-pg-migrate` overrides нужно пересмотреть — подробности в [docs/PLAN.md](docs/PLAN.md#открытые-вопросы-backend).
- **`npm audit` после B8:** 2 уязвимости уровня moderate — `@stablelib/ed25519@1.0.3` (GHSA-x3ff-w252-2g7j, подделка подписи Ed25519) через `@anthropic-ai/sdk` → `standardwebhooks@1.4.1`. Этот код проверяет подписи вебхуков и в API не вызывается (мы только отправляем запросы в Messages API). `npm audit fix` не запускался — решение отложено (PLAN, открытые вопросы).

## Тесты

Тесты в `tests/`: health, ошибки, валидация, env, CORS, плагин БД, миграции, RLS и права ролей Supabase (эмуляция), защита `migrate:down` (правила и CLI), seed (идемпотентность), контент курса (эталонные решения проходят тесты задач, подсказки не раскрывают ответ), AI-наставник (поддельный AI-клиент; запрос к Claude API — через SDK с подменённым `fetch`, без сети), мини-проекты и Code Arena (настоящая песочница). Тесты БД работают на настоящем движке PostgreSQL (PGlite или `TEST_DATABASE_URL`), без моков.

### Роль приложения на Supabase (`codequest_api`)

Миграция 003 создаёт групповую роль `codequest_app` (без входа) и её права. LOGIN-роль для API с паролем создаётся **один раз вручную** — пароль не должен попадать в миграции и git:

```sql
-- под владельцем (postgres), после npm run migrate
create role codequest_api login password '<длинный случайный пароль>'
  nosuperuser nobypassrls nocreatedb nocreaterole noreplication inherit in role codequest_app;
```

- Пароль из SQL-редактора может попасть в журналы Supabase. Надёжнее передать готовый SCRAM-хеш (`password 'SCRAM-SHA-256$4096:…'`) или сменить пароль через `\password codequest_api` в `psql` — он отправляет только хеш. В проекте Code-Quest роль создана именно с SCRAM-хешем, пароль есть только в локальном `.env`.
- Строка для API: `postgresql://codequest_api.<ref>:<пароль>@aws-1-<регион>.pooler.supabase.com:5432/postgres?sslmode=require&uselibpqcompat=true` → `APP_DATABASE_URL` (локально в `.env`, на Render — в настройках сервиса).
- Смена пароля: `alter role codequest_api password '…'` (или `\password`) и обновить `APP_DATABASE_URL`.

### Тестовые роли PostgreSQL и их очистка

`tests/security.test.ts` эмулирует Supabase. Если ролей `anon`, `authenticated`, `service_role`, `codequest_rls_probe` нет, он создаёт их (`NOLOGIN`) и помечает комментарием `codequest-tests: created by tests/security.test.ts, …`. Существующие роли тест не создаёт заново, не помечает и не удаляет.

- **PGlite (по умолчанию):** роли живут только в памяти процесса теста и исчезают сами. Ничего чистить не нужно.
- **`TEST_DATABASE_URL`:** роли — объекты всего сервера PostgreSQL, поэтому после прогона они **остаются** на нём. Тесты их автоматически **не удаляют**: на сервере могут быть настоящие роли с теми же именами (например, в Supabase).

Удалять вручную можно, только если выполнены **все** условия:
1. сервер — отдельный тестовый или локальный PostgreSQL, **не Supabase и не production**;
2. у роли стоит метка `codequest-tests` — значит, её создал тест;
3. роль никто не использует, кроме тестовых баз.

```sql
-- 1. Посмотреть, какие роли созданы тестами (только с меткой):
select rolname, shobj_description(oid, 'pg_authid') as comment
  from pg_roles
 where rolname in ('anon', 'authenticated', 'service_role', 'codequest_rls_probe')
   and shobj_description(oid, 'pg_authid') like 'codequest-tests:%';

-- 2. Для каждой такой роли — в КАЖДОЙ базе, где она получала права (тестовой базе):
DROP OWNED BY codequest_rls_probe;   -- снимает выданные ей права в текущей базе
-- 3. Затем один раз на сервере:
DROP ROLE codequest_rls_probe;
```

Роль без метки не удалять: её создали не тесты.

Роль `codequest_app` создаёт **миграция 003**, а не тесты, поэтому метки у неё нет. На отдельном тестовом сервере (`TEST_DATABASE_URL`) после прогона она остаётся; удалять её там можно тем же способом (`DROP OWNED BY codequest_app` в каждой тестовой базе, затем `DROP ROLE codequest_app`). **На Supabase её не удалять** — от неё зависит API.

## Документация

- [docs/PROJECT_SPEC.md](docs/PROJECT_SPEC.md) — полное техническое задание CodeQuest: каким должен быть продукт (одинаковая копия лежит во frontend)
- [docs/API.md](docs/API.md) — действующий контракт API для web и mobile
- `/docs` на работающем сервере — Swagger UI, `/docs/openapi.json` — спецификация OpenAPI 3.1 (`src/docs/openapi.ts`)
- [docs/PLAN.md](docs/PLAN.md) — план реализации backend до демо (B0–B10) и статус задач
- [AGENTS.md](AGENTS.md) — структура, архитектурные решения и правила кода

## Деплой (Render)

**Сервис на Render ещё не создан.** Код к деплою готов (B10): `helmet`, `TRUST_PROXY`, `engines`, smoke-скрипт, `render.yaml`. Порядок:

1. **База (Supabase), с машины разработчика** — владельцем таблиц (`DATABASE_URL`, session pooler): `npm run migrate`, затем `npm run seed`. На Supabase уже применены 001–010 и выполнен seed (2026-12-03).
2. **Render → New → Blueprint** из этого репозитория: настройки берутся из [`render.yaml`](render.yaml) — build `npm ci && npm run build`, start `npm start`, health check `/health`, `NODE_VERSION` 22.23.5 (проверена на Linux в Docker), бесплатный план, регион Singapore — ближайший к базе Supabase (Токио): на запрос API приходится несколько обращений к БД, из Европы каждое стоило бы ~250 мс. `JWT_SECRET` Render сгенерирует сам, `APP_DATABASE_URL`, `CORS_ORIGINS` и ключи AI спросит при создании.
3. **Переменные на Render:** `NODE_ENV=production`, `APP_DATABASE_URL` (роль `codequest_api`, session pooler — у Render нет исходящего IPv6), `JWT_SECRET`, `CORS_ORIGINS` (точный домен Vercel), `TRUST_PROXY=1`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` (любые из них; без всех наставник работает в офлайн-режиме). `DATABASE_URL` владельца на Render **не нужна**: миграции и seed выполняются отдельно (п. 1). Если используется Pre-Deploy Command `npm run migrate`, `DATABASE_URL` понадобится и там.
4. **Проверка:** `npm run smoke -- https://<api>.onrender.com https://<frontend>.vercel.app --require-ai` — health, CORS preflight (свой origin разрешён, чужой нет), регистрация, курс, решение кода, статистика, проекты, Arena, подсказка и чат наставника (`--require-ai` — шаг падает, если наставник отвечает не через Claude API: ключ не задан или не работает). Скрипт создаёт пользователя `smoke-<время>@codequest.dev`; удалить: `delete from users where email like 'smoke-%@codequest.dev'` (владельцем БД).
5. Бесплатный инстанс Render засыпает после простоя — на время демо платный инстанс или внешний ping `/health` раз в 10 минут.

### Передача API Flutter-разработчику

Домена и ссылки Flutter пока нет — это не мешает: нативному приложению CORS не нужен (его проверяет только браузер), `CORS_ORIGINS` — только для web-домена Vercel.

1. После деплоя дать ссылки `https://<api>.onrender.com/docs` (Swagger) и `.../docs/openapi.json`.
2. Авторизация: `POST /auth/login` → `data.token` → заголовок `Authorization: Bearer <token>` (JWT, 7 дней; хранить в secure storage).
3. Язык: заголовок `Accept-Language: ky | ru | en` в каждом запросе.
4. Ошибки: показывать `error.message`, ветвиться по `error.code`.
5. Бесплатный Render засыпает: первый запрос после простоя — до ~1 минуты; в приложении таймаут ≥ 60 с и экран «сервер просыпается».
6. Тестовый аккаунт — демо-ученик (`DEMO_USER_PASSWORD`); пароль передавать лично, не в чате и не в репозитории. Пароль администратора не передавать.
7. До этого на Supabase применить миграции 011 и 012 (`npm run migrate`, владельцем) и `npm run seed`: без них нет трёх языков и роли admin.

## Ограничения MVP

- Один язык курсов — JavaScript (ТЗ: «один законченный курс JavaScript»).
- **Песочница для кода (B6) — ограниченная, уровня MVP** (ТЗ допускает). Каждый запуск — отдельный процесс Node (`plugins/sandbox`): пустой env (нет секретов API), `--permission` (нет чтения/записи файлов, дочерних процессов, workers, addons), лимит памяти 64 МБ, общий лимит времени 2 с с принудительным kill, не больше 2 запусков одновременно и 20 в очереди. Внутри — `node:vm` с собственным глобальным объектом (`DONT_CONTEXTIFY`), без `require`, `process`, таймеров, `eval`. `vm` сам по себе не граница безопасности: защиту дают отдельный процесс и kill. Это не изоляция уровня контейнера (Judge0 / Piston / gVisor) — для публичного запуска после хакатона песочницу стоит вынести в отдельный сервис.
- Песочница проверена тестами на Windows (Node 25.2) и на Linux (Docker, Node 22.23.5): все тесты проходят. На 0,1 CPU (бесплатный Render) одна проверка кода — 0,5–2,3 с, три одновременно — около 3 с; на платном инстансе — быстрее. На самом Render — smoke после деплоя.
- **AI-наставник** отвечает всегда. Провайдеры — цепочкой **Groq → Gemini → Claude** (заданы те, для которых есть ключ): исчерпал лимит (`429`) или упал — запрос сразу уходит следующему, а исчерпавший пропускается до конца паузы (`retry-after` или 60 с; неверный ключ — 10 мин; сбой — 30 с), поэтому ученик не ждёт таймаута. Таймаут одного запроса — 8 с (Claude — 10 с). Лимиты бесплатных тарифов провайдеры меняют, точные числа — в их консолях. Паузы хранятся в памяти процесса. Если не ответил никто — заранее написанные подсказки (по 3 на задание), разбор частых ошибок JavaScript, простые проверки кода, абзац теории урока, словарь базовых тем. Офлайн-ответы проще ответов модели. История чата не хранится на сервере — её присылает клиент (до 10 реплик). Лимит — 20 запросов в минуту на пользователя, в памяти процесса.
- Остальное, что не входит в MVP, — [docs/PROJECT_SPEC.md](docs/PROJECT_SPEC.md#21-mvp-и-этапы-развития-тз-8-10).

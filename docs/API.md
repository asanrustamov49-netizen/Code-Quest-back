# CodeQuest API — контракт

Контракт для web (Next.js) и mobile (Flutter). Любое изменение эндпоинта сначала фиксируется здесь.

- **Base URL (локально):** `http://localhost:4000`
- **Base URL (production):** будет добавлен после деплоя на Render (B10).
- **Формат:** JSON, `Content-Type: application/json`, UTF-8.
- **Лимит тела запроса:** 100 КБ.

> Раздел «Реализовано» описывает только то, что есть в коде и покрыто тестами. Всё остальное — в разделе «Запланировано».

---

## Язык ответов (реализовано в B11)

API отвечает на трёх языках: `ky` (кыргызский), `ru` (русский, по умолчанию) и `en` (английский).

**Как выбирается язык.** Язык каждого запроса задаёт заголовок `Accept-Language`. Клиент передаёт его во **всех** запросах, включая вход, регистрацию и `/health`.

| Заголовок | Язык ответа |
|---|---|
| `Accept-Language: ky` / `ru` / `en` | этот язык |
| нет заголовка, пустой или неизвестный язык (`de`, `*`) | `ru` |
| полная форма браузера (`en-US,en;q=0.9,ru;q=0.8`) | первый из `ky`/`ru`/`en` по убыванию `q`; регион (`-US`) не учитывается |

- Язык профиля (`profile.locale`, `PATCH /auth/me`) **не** подставляется автоматически: это сохранённый выбор пользователя. Клиент читает его после входа и дальше шлёт в `Accept-Language`.
- Каждый ответ содержит `Content-Language: ky|ru|en` и `Vary: Accept-Language` (вместе с `Vary: Origin`). `Accept-Language` входит в CORS-safelisted заголовки и preflight не вызывает.
- **Запасной язык — `ru`.** Если для какого-то текста нет перевода на выбранный язык, отдаётся русский текст. Это касается отдельного поля, а не всего ответа.

**Что переводится:**

| Где | Поля |
|---|---|
| курсы, модули, уроки (`/courses`, `/courses/:id`, `/lessons/:id`) | `title`, `description`, `contentMd` |
| задания (`/lessons/:id`, `/exercises/:id`, `/arena`) | `prompt`, `choices`, `tests[].name` |
| проверка ответа (`POST /exercises/:id/submit`, `POST /projects/:id/complete`) | `feedback`, `tests[].name` (включая «Скрытый тест N») |
| разбор Arena (`/exercises/:id/review`) | `explanation`, `tests[].name` |
| достижения (`/achievements`, `newAchievements`) | `title`, `description` |
| мини-проекты (`/projects`, `/projects/:id`) | `title`, `description`, `checklist[].text`, `requiredModule.title`, `tests[].name` |
| AI-наставник (`/mentor/*`) | ответ модели и офлайн-режима, заранее написанные подсказки, `disclaimer` |
| все ошибки | `error.message` и `error.details[].message` (включая ошибки валидации) |

**Что не переводится:** код (`starterCode`, `solution`, `tests[].call`), ожидаемые значения тестов (`tests[].expected`), идентификаторы, `slug`, коды ошибок (`error.code`) и `path` в `details`. Если ответ задачи — русская строка (например, функция должна вернуть `"ноль"`), в условии на любом языке остаётся именно она: проверка сравнивает с ней. Вывод `console.log` и текст ошибок JavaScript (`ReferenceError: …`) отдаются как есть.

Номера вариантов `choices` и пунктов `checklist` одинаковы на всех языках: ответ `{ "index": 1 }` и отметки чек-листа от языка не зависят.

---

## Формат ответов

### Успех

```json
{ "data": { ... } }
```

Для списков позже добавится `meta` (пагинация) — пока ни один эндпоинт его не возвращает.

### Ошибка

Все ошибки, включая 404 и 500, приходят в одном формате:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Некорректные данные запроса",
    "details": [ { "path": "body.name", "message": "..." } ]
  }
}
```

| Поле | Тип | Описание |
|---|---|---|
| `error.code` | string | машинный код, на него опирается клиент |
| `error.message` | string | человекочитаемое сообщение на языке запроса (раздел «Язык ответов»), можно показывать пользователю |
| `error.details` | any, необязательно | подробности; есть только у некоторых кодов |

Stack trace и внутренние тексты ошибок в ответ никогда не попадают.

### Коды ошибок (реализованы)

| HTTP | `code` | Когда | `details` |
|---|---|---|---|
| 400 | `INVALID_JSON` | тело запроса с `Content-Type: application/json` не разбирается как JSON | нет |
| 400 | `VALIDATION_ERROR` | params/query/body не прошли zod-схему эндпоинта (middleware `validate`) | массив `{ path, message }`, `path` вида `body.name`, `params.id`, `query.page` |
| 401 | `UNAUTHORIZED` | нет заголовка `Authorization: Bearer`, токен поддельный, просрочен или пользователь удалён | нет |
| 401 | `INVALID_CREDENTIALS` | неверный email или пароль при входе (одно сообщение для обоих случаев) | нет |
| 403 | `FORBIDDEN` | `/admin/*` для пользователя без роли `admin` | нет |
| 403 | `LESSON_LOCKED` | урок закрыт: не пройден предыдущий урок или prerequisite | нет |
| 403 | `MENTOR_DISABLED` | `POST /mentor/hint` или `POST /mentor/chat` для задания Code Arena — там AI-подсказок нет | нет |
| 403 | `PROJECT_LOCKED` | проект закрыт: модуль, после которого он открывается, ещё не пройден | нет |
| 403 | `REVIEW_LOCKED` | разбор задачи Arena: задача не решена и попыток меньше 3 | нет |
| 404 | `NOT_FOUND` | нет такого маршрута (или метода на маршруте); нет запрошенного объекта (например, курса) | нет |
| 409 | `EMAIL_TAKEN` | регистрация с email, который уже занят | нет |
| 409 | `LESSON_HAS_EXERCISES` | `POST /progress/lesson-complete` для урока с заданиями | нет |
| 413 | `PAYLOAD_TOO_LARGE` | тело больше 100 КБ | нет |
| 429 | `RATE_LIMITED` | превышен лимит запросов (см. раздел «Лимиты») | нет |
| 500 | `INTERNAL_ERROR` | непредвиденная ошибка сервера; подробности — только в логах | нет |
| 503 | `SERVICE_UNAVAILABLE` | `/health`: база данных не ответила | нет |
| 503 | `SANDBOX_BUSY` | очередь проверки кода переполнена — повторить через несколько секунд | нет |

Тексты `details[].message` у `VALIDATION_ERROR` — на языке запроса (zod 4: локали `ru` и `en`, кыргызская — своя). Клиент опирается на `code` и `path`, текст можно показывать пользователю.

---

## Интерактивная документация (Swagger, `/docs`)

- **`GET /docs`** — Swagger UI: все эндпоинты, схемы ответов, кнопка **Authorize** (вставить `token` из `/auth/login`) и **Try it out** — запросы прямо из браузера к этому серверу.
- **`GET /docs/openapi.json`** — спецификация OpenAPI 3.1 (`src/docs/openapi.ts`). Из неё Flutter-разработчик генерирует Dart-клиент:
  `npx @openapitools/openapi-generator-cli generate -i https://<api>.onrender.com/docs/openapi.json -g dart-dio -o codequest_api` (генератор ставится на его машине, в backend его нет).
- `/docs` — без авторизации и лимитов; секретов в спецификации нет. Тест `tests/openapi.test.ts` проверяет, что каждый путь спецификации существует в API.
- **Главный контракт — по-прежнему этот файл**: правила (XP, серии, ошибки, языки) описаны здесь; новый эндпоинт добавляется и сюда, и в `openapi.ts`.

---

## Реализовано

### `GET /health`

Проверка, что API запущен **и база данных отвечает** (`select 1`, ждём не дольше 2 с). Без авторизации. Используется как health check на Render.

**Ответ `200`** — API и БД работают:

```json
{ "data": { "status": "ok" } }
```

**Ответ `503`** — API работает, но БД не ответила:

```json
{ "error": { "code": "SERVICE_UNAVAILABLE", "message": "База данных недоступна" } }
```

Других методов на `/health` нет: например, `POST /health` → `404 NOT_FOUND`.

Пример:

```bash
curl http://localhost:4000/health
```

### Любой неизвестный маршрут

**Ответ `404`:**

```json
{ "error": { "code": "NOT_FOUND", "message": "Маршрут GET /nope не найден" } }
```

### Битый JSON в теле

```bash
curl -X POST http://localhost:4000/health -H "Content-Type: application/json" -d "{bad"
```

**Ответ `400`:**

```json
{ "error": { "code": "INVALID_JSON", "message": "Тело запроса — некорректный JSON" } }
```

Разбор тела происходит до поиска маршрута, поэтому битый JSON даёт `400`, даже если маршрута не существует.

---

## CORS (реализовано в B1)

Браузерный клиент может обращаться к API только с origin из списка `CORS_ORIGINS` на backend (точное совпадение). Локально по умолчанию разрешён `http://localhost:3000`; в production список задаётся явно. Preview-домены Vercel автоматически **не** разрешаются.

| Ситуация | Ответ |
|---|---|
| `Origin` из списка | обычный ответ + `Access-Control-Allow-Origin: <этот origin>` |
| Preflight `OPTIONS` от origin из списка | `204`, `Access-Control-Allow-Methods: GET,POST,PATCH,DELETE`, `Access-Control-Allow-Headers: Content-Type,Authorization`, `Access-Control-Max-Age: 600` |
| `Origin` не из списка | обычный ответ **без** CORS-заголовков (браузер заблокирует чтение); preflight проходит к маршрутам и обычно получает `404` |
| Без `Origin` (curl, нативный Flutter, health check) | обычный ответ без CORS-заголовков |

- `Vary: Origin` есть во всех ответах.
- Ответы с ошибками (400/404/413/500) для разрешённого origin тоже содержат `Access-Control-Allow-Origin` — фронт может прочитать `error.message`.
- **Credentials не поддерживаются**: `Access-Control-Allow-Credentials` не отправляется, `*` не используется. Клиент передаёт токен заголовком `Authorization: Bearer` (с B2), **не** использует cookies и **не** ставит `credentials: "include"` в `fetch`.

## Авторизация (реализовано в B2)

- После `register` / `login` клиент получает `token` (JWT, HS256) и передаёт его в каждом защищённом запросе:
  `Authorization: Bearer <token>` — одинаково для web и Flutter. Cookies не используются.
- Срок жизни токена — `JWT_EXPIRES_IN` на backend (по умолчанию `7d`). Просроченный токен → `401 UNAUTHORIZED`: клиент удаляет токен и отправляет на вход.
- Выход — на клиенте: удалить токен. Отдельного эндпоинта нет.
- Обновления токена (refresh) нет.

### Объекты

**User**

```json
{ "id": "3f1c…-uuid", "email": "demo@codequest.dev", "name": "Демо", "createdAt": "2026-12-02T10:00:00.000Z" }
```

**Profile**

```json
{ "avatar": null, "locale": "ru", "timezone": "Asia/Bishkek", "dailyGoalXp": 30 }
```

- `avatar` — строка до 200 символов или `null`. Формат (ссылка, id персонажа) по ТЗ ещё требует уточнения, сервер его не интерпретирует.
- `locale` — сохранённый язык интерфейса: `ky`, `ru` (по умолчанию) или `en`. Язык ответов он не меняет — его задаёт `Accept-Language` (раздел «Язык ответов»).

**Stats**

```json
{ "xp": 0, "level": 1, "streakCurrent": 0, "streakBest": 0, "lastActiveDate": null }
```

- `lastActiveDate` — `"YYYY-MM-DD"` (дата в `timezone` пользователя) последнего дня с активностью или `null`. Правила XP, уровня и серии — раздел «Геймификация».
- `streakCurrent` — текущая серия: если последний активный день раньше вчерашнего (в `timezone` пользователя), серия прервана и здесь `0`, хотя `lastActiveDate` и `streakBest` сохраняются. Так же считает `GET /stats`.

`password_hash` и любые его производные **никогда** не возвращаются.

### `POST /auth/register`

Тело:

| Поле | Тип | Правила |
|---|---|---|
| `email` | string | email; пробелы по краям убираются, приводится к нижнему регистру; до 254 символов |
| `password` | string | от 8 символов и не больше 72 байт в UTF-8 (≈ 36 символов кириллицей) — ограничение bcrypt |
| `name` | string | пробелы по краям убираются; 1–100 символов |

**`201`:** `{ "data": { "token": "<JWT>", "user": User } }`. Вместе с пользователем создаются его `Profile` (значения по умолчанию) и `Stats`.

Ошибки: `400 VALIDATION_ERROR`, `409 EMAIL_TAKEN`, `429 RATE_LIMITED`.

### `POST /auth/login`

Тело: `{ "email": string, "password": string }`. Email приводится к нижнему регистру так же, как при регистрации; `password` — непустая строка до 1024 символов (длиннее → `400`).

**`200`:** `{ "data": { "token": "<JWT>", "user": User } }`.

Ошибки: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS` (одинаково для неизвестного email и неверного пароля), `429 RATE_LIMITED`.

### `GET /auth/me` 🔒

**`200`:** `{ "data": { "user": User & { "role": "student" | "admin" }, "profile": Profile, "stats": Stats } }`. `role` (миграция 012) — только здесь: по нему клиент показывает ссылку на админку. Роль не задаётся при регистрации и не меняется через API — администратора создаёт `npm run seed` (`ADMIN_USER_PASSWORD`, аккаунт `admin@codequest.dev`).

Ошибки: `401 UNAUTHORIZED`.

### `PATCH /auth/me` 🔒

Тело — любое непустое подмножество полей (Profile / Settings):

| Поле | Тип | Правила |
|---|---|---|
| `name` | string | 1–100 символов после обрезки пробелов |
| `avatar` | string \| null | до 200 символов; `null` — убрать аватар |
| `timezone` | string | IANA-зона в точном написании, например `Asia/Bishkek`, `Europe/Moscow`, `UTC` (значение `Intl.DateTimeFormat().resolvedOptions().timeZone` браузера подходит). Смещения вида `+05:00` и имена в другом регистре (`europe/moscow`) → `400` |
| `dailyGoalXp` | integer | 5–1000 |
| `locale` | string | `ky`, `ru` или `en`; другое значение (`kg`, `RU`, `en-US`) → `400` |

Пустое тело `{}` → `400 VALIDATION_ERROR`. Неизвестные поля отбрасываются.

**`200`:** то же, что `GET /auth/me`, с обновлёнными данными.

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`.

### Изоляция данных в БД (внутреннее, контракт не меняется)

- Каждый пользователь получает только свои данные — это обеспечивают сервисы API (`where user_id = …` по id из токена).
- Второй уровень защиты — в PostgreSQL (с 2026-12-03, миграция 003): API работает отдельной ролью без прав владельца, и RLS-политики пропускают только строки пользователя из токена. Включено и проверено на Supabase (docs/PLAN.md, B2.1). Для клиентов ничего не меняется: контракт и коды ошибок те же.

### Лимиты

- `POST /auth/register` и `POST /auth/login` — **10 запросов в минуту с одного IP** (общий счётчик на оба маршрута). Превышение → `429 RATE_LIMITED`; ответ содержит заголовки `RateLimit-*` и `Retry-After` (секунды).
- `POST /mentor/hint`, `POST /mentor/explain` и `POST /mentor/chat` — **20 запросов в минуту на пользователя** (общий счётчик). Превышение → `429 RATE_LIMITED` с теми же заголовками.

🔒 — нужен заголовок `Authorization: Bearer <token>`.

## Курсы и карта прогресса (реализовано в B3)

Оба эндпоинта 🔒: статусы уроков и прогресс считаются для пользователя из токена.

### Объекты

**CourseSummary**

```json
{
  "id": 1, "slug": "javascript-basics", "title": "JavaScript с нуля", "description": "…",
  "language": "javascript", "level": "beginner",
  "lessonsCount": 9, "completedLessons": 2, "progressPercent": 22
}
```

- `level` — `beginner | intermediate | advanced`.
- `progressPercent` — целое 0–100: `round(completedLessons / lessonsCount * 100)`; курс без уроков → `0`.
- Пройденным считается урок со статусом прогресса `completed` (урок, начатый и не завершённый, не считается).

**LessonStatus** — `"completed" | "current" | "locked"`:

- `completed` — урок пройден (остаётся `completed`, даже если его предусловие не пройдено);
- `current` — урок открыт и ещё не пройден;
- `locked` — урок закрыт.

Правило открытия: урок открыт, если пройден его `prerequisite` (заданный урок), а если предусловия нет — пройден **предыдущий урок курса**. Порядок уроков сквозной по курсу: модули по `position`, внутри модуля уроки по `position`; первый урок модуля 2 открывается после последнего урока модуля 1. Первый урок курса открыт всегда. Из-за предусловий открытых непройденных уроков (`current`) может быть больше одного.

### `GET /courses` 🔒

**`200`:** `{ "data": CourseSummary[] }` — только опубликованные курсы, по возрастанию `id`.

Ошибки: `401 UNAUTHORIZED`.

### `GET /courses/:id` 🔒

`id` — целое положительное число.

**`200`:**

```json
{
  "data": {
    "…": "все поля CourseSummary",
    "modules": [
      {
        "id": 1, "slug": "js-variables", "title": "Переменные", "description": "…", "position": 1,
        "lessons": [
          { "id": 1, "slug": "js-hello", "title": "Первая программа", "position": 1, "xpReward": 10, "status": "completed" },
          { "id": 2, "slug": "js-let-const", "title": "let и const", "position": 2, "xpReward": 10, "status": "current" }
        ]
      }
    ]
  }
}
```

Модули и уроки — в порядке `position`. Текст урока и задания здесь не отдаются (это `GET /lessons/:id`, B4).

Ошибки: `400 VALIDATION_ERROR` (`id` не целое положительное), `401 UNAUTHORIZED`, `404 NOT_FOUND` (курса нет или он не опубликован).

## Уроки и задания (реализовано в B4)

Все эндпоинты 🔒. Урок и его задания доступны, только если урок открыт для пользователя (статус `completed` или `current`, правила — в разделе «Курсы и карта прогресса»). Закрытый урок → `403 LESSON_LOCKED`. Урок или задание неопубликованного курса, как и несуществующий id, → `404 NOT_FOUND`. `id` — целое положительное число, иначе `400 VALIDATION_ERROR`.

Правильные ответы, эталонные решения, подсказки и скрытые тесты **никогда** не отдаются клиенту.

### Объекты

**Exercise**

```json
{
  "id": 1, "lessonId": 1, "slug": "js-hello-choice", "type": "choice", "position": 1, "xpReward": 5,
  "prompt": "Какая команда выводит текст в консоль в JavaScript?",
  "starterCode": null,
  "choices": ["print(\"Привет\")", "console.log(\"Привет\")", "echo \"Привет\"", "System.out(\"Привет\")"],
  "tests": null
}
```

| Поле | Когда заполнено |
|---|---|
| `lessonId` | урок задания; `null` — задача Code Arena (вне уроков) |
| `type` | `choice` \| `concept` \| `fill_blank` \| `predict_output` \| `code` \| `fix_bug` |
| `starterCode` | `fill_blank` (код с пропусками `___`), `predict_output` (код, вывод которого надо предсказать), `code` / `fix_bug` (стартовый код); иначе `null` |
| `choices` | `choice`, `concept` — варианты ответа; иначе `null` |
| `tests` | `code`, `fix_bug` — только открытые тесты `[{ "name", "call", "expected" }]` (скрытые не передаются); иначе `null` |

**Lesson**

```json
{
  "id": 1, "courseId": 1, "moduleId": 1, "slug": "js-hello", "title": "Первая программа",
  "position": 1, "xpReward": 10, "status": "current",
  "contentMd": "# Первая программа\n…",
  "exercises": [{ …Exercise, "solved": false }]
}
```

`exercises[].solved` — у пользователя есть верная попытка по этому заданию (прогресс по заданиям сохраняется: после перезагрузки страницы фронтенд видит, что уже решено). В `GET /exercises/:id` этого поля нет.

- `contentMd` — теория в Markdown. `status` — `completed` или `current`. `exercises` — по `position`.

### `GET /lessons/:id` 🔒

**`200`:** `{ "data": Lesson }`.

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 LESSON_LOCKED`, `404 NOT_FOUND`.

### `GET /exercises/:id` 🔒

**`200`:** `{ "data": Exercise }`.

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 LESSON_LOCKED`, `404 NOT_FOUND`.

### `POST /exercises/:id/submit` 🔒

Тело: `{ "answer": … }`, форма `answer` зависит от типа задания:

| Тип | `answer` | Как проверяется |
|---|---|---|
| `choice`, `concept` | `{ "index": 1 }` — номер выбранного варианта в `choices`, с 0 | совпадение номера |
| `fill_blank` | `{ "values": ["let"] }` — значения пропусков `___` по порядку, до 20 строк по 200 символов | число значений совпадает, каждое равно эталону после нормализации пробелов: края обрезаются, любые подряд идущие пробелы, табы и переносы → один пробел; регистр важен |
| `predict_output` | `{ "output": "Привет\n5" }` — до 10 000 символов | `\r\n` → `\n`, пробелы в конце строк и пустые строки в начале и конце не учитываются |
| `code`, `fix_bug` | `{ "code": "…" }` — JavaScript, до 20 000 символов | код выполняется в песочнице, затем каждый тест задания (открытый и скрытый); пройдено, если пройдены все тесты (подробно — ниже, «Проверка кода») |

Неверная форма `answer` для типа задания (например, `{ "index": "1" }` для `choice`) → `400 VALIDATION_ERROR` с `path` вида `body.answer.index`. Неверное значение — это не ошибка, а `failed`.

**`200`:**

```json
{
  "data": {
    "status": "passed", "passed": true, "feedback": "Верно!", "lessonCompleted": false,
    "xpAwarded": 8, "levelUp": false, "newAchievements": []
  }
}
```

- `status` — `passed` | `failed`, для `code` / `fix_bug` ещё `error` (код не выполнился: синтаксическая ошибка, исключение, нехватка памяти) и `timeout` (выполнялся дольше лимита); `passed` — `true` только при `passed`.
- `feedback` — сообщение для ученика на русском. Правильный ответ в нём не раскрывается.
- `xpAwarded` — XP, начисленный этой попыткой: за **первое** верное решение задания плюс XP урока, если попытка его завершила (`lessonCompleted: true`). Повторное верное решение и неверная попытка → `0`. Правила — раздел «Геймификация».
- `levelUp` — `true`, если после этой попытки уровень вырос.
- `newAchievements` — достижения, полученные этой попыткой: `[{ "code": "first_lesson", "title": "Первый шаг", "description": "…", "icon": "🚀" }]`; обычно `[]`.
- Только для `code` / `fix_bug`: `tests` — результаты тестов и `output` — что код вывел через `console.log` (строки через `\n`, до 10 000 символов). См. «Проверка кода».
- `lessonCompleted` — `true`, если именно эта попытка завершила урок (все задания урока решены); при повторных попытках в уже завершённом уроке — `false` (с B5).
- Каждая попытка (верная и неверная) сохраняется в истории решений.

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 LESSON_LOCKED`, `404 NOT_FOUND`, `503 SANDBOX_BUSY` (`code` / `fix_bug`: очередь проверки кода переполнена — повторить через несколько секунд).

### Проверка кода (`code`, `fix_bug`, реализовано в B6)

Ответ `200` для задания с кодом:

```json
{
  "data": {
    "status": "failed", "passed": false, "feedback": "Пройдено тестов: 1 из 2.",
    "tests": [
      { "name": "sum(1, 2) = 3", "passed": true, "hidden": false, "expected": 3, "actual": 3 },
      { "name": "Скрытый тест 1", "passed": false, "hidden": true }
    ],
    "output": "отладка",
    "lessonCompleted": false, "xpAwarded": 0, "levelUp": false, "newAchievements": []
  }
}
```

- Код ученика выполняется как скрипт, затем каждый тест (`call`, например `sum(1, 2)`) вычисляется **в том же окружении** — переменные и функции верхнего уровня доступны тестам. Результат сравнивается с `expected` как значения JSON.
- `tests[]` — в порядке тестов задания. Открытый тест: `name`, `passed`, `hidden: false`, `expected`, `actual` (если вычислен; `undefined` → поле отсутствует) и `error` (`"ReferenceError: sum is not defined"`, если вызов упал). Скрытый тест: только `name` вида «Скрытый тест N», `passed` и `hidden: true` — его условие, ожидаемое и полученное значения не раскрываются.
- `status: "error"`: код не выполнился; `feedback` содержит тип и текст ошибки, например `"Ошибка в коде: SyntaxError: Unexpected token '}'"`; все тесты — `passed: false`.
- `status: "timeout"`: на код и все тесты вместе — **2 секунды**; бесконечный цикл прерывается. `tests` — все `passed: false`.
- Окружение: только стандартный JavaScript и `console.log`. Нет `require`, `import`, `process`, сети, файлов, таймеров (`setTimeout` и т. п. недоступны). Память ограничена.
- Одновременно проверяются 2 решения, ещё до 20 ждут в очереди; при переполнении — `503 SANDBOX_BUSY`.

## Прогресс (реализовано в B5)

**Когда урок завершается.** Урок с заданиями завершается автоматически: при верной попытке (`POST /exercises/:id/submit`), после которой у пользователя есть хотя бы одна верная попытка по **каждому** заданию урока, включая `code` / `fix_bug`. Урок без заданий (только теория) завершается вызовом `POST /progress/lesson-complete`. Завершённый урок остаётся завершённым: неверные попытки после этого его не «открывают» обратно.


### `GET /progress` 🔒

Query: `courseId` — необязательно, целое положительное. Без него — первый опубликованный курс (по `id`).

**`200`:**

```json
{ "data": { "courseId": 1, "percent": 8, "completedLessons": [1], "lastLessonId": 2, "nextLessonId": 2 } }
```

- `percent` — как `progressPercent` в `GET /courses`.
- `completedLessons` — id завершённых уроков курса в порядке курса.
- `lastLessonId` — урок курса, с которым пользователь работал последним (последний начатый или завершённый); `null`, если ещё не начинал. Урок считается начатым с первой отправки ответа по его заданию.
- `nextLessonId` — рекомендация следующего шага: первый открытый незавершённый урок курса (статус `current`) в порядке курса; `null`, если курс пройден. Для «Продолжить урок» на Dashboard.

Ошибки: `400 VALIDATION_ERROR` (`query.courseId`), `401 UNAUTHORIZED`, `404 NOT_FOUND` (курса нет, он не опубликован или опубликованных курсов нет).

### `POST /progress/lesson-complete` 🔒

Тело: `{ "lessonId": 5 }` — для уроков **без заданий**. Повторный вызов для завершённого урока — снова `200` (с `xpAwarded: 0`).

**`200`:**

```json
{ "data": { "lessonId": 5, "status": "completed", "nextLessonId": 6, "xpAwarded": 10, "levelUp": false, "newAchievements": [] } }
```

- `nextLessonId` — как в `GET /progress`.
- `xpAwarded`, `levelUp`, `newAchievements` — как в ответе submit: XP урока начисляется при первом завершении, повторный вызов → `xpAwarded: 0`.

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 LESSON_LOCKED`, `404 NOT_FOUND`, `409 LESSON_HAS_EXERCISES` (у урока есть задания — он завершается только через их решение).

## Геймификация (реализовано в B7)

**XP.**
- Задание: `xpReward` задания — только за **первое** верное решение. Если до этого решения пользователь не брал подсказку AI Mentor по этому заданию (B8), XP ×1,5 с округлением вверх: `5 → 8`, `10 → 15`.
- Урок: `xp_reward` урока — один раз, при первом завершении (последнее нерешённое задание решено или `POST /progress/lesson-complete` для урока-теории).
- Проект: `xpReward` проекта — один раз, при первой успешной сдаче (`POST /projects/:id/complete`), без бонусов.
- Повторные решения и повторные завершения XP не дают.

**Уровень:** `level = floor(sqrt(xp / 50)) + 1`: уровень 2 — с 50 XP, 3 — с 200, 4 — с 450. До следующего уровня нужно `50 · level² − xp`.

**Серия (streak).** День считается активным, если в этот день пользователь верно решил задание (в том числе повторно), завершил урок или успешно сдал проект. Неверные попытки день не засчитывают. Дата — в `timezone` профиля пользователя на момент действия. Первое действие за день: вчера был активный день → серия +1; иначе серия = 1. Повторные действия в тот же день серию не меняют. `streakBest` — лучшая серия. Смена часового пояса серию не сбрасывает: если по новому поясу «сегодня» раньше последнего активного дня, это считается тем же днём.

**Дневная цель:** `todayXp` — XP, начисленный сегодня (дата в `timezone` пользователя); цель — `dailyGoalXp` из профиля (`PATCH /auth/me`).

**Достижения** выдаются автоматически в той же операции, что и XP (submit, lesson-complete, сдача проекта), один раз:

| `code` | Условие |
|---|---|
| `first_lesson` | завершён 1 урок |
| `first_code` | верно решено 1 задание типа `code` (`fix_bug` не считается) |
| `no_hints_5` | 5 заданий решены без подсказки AI (до первого верного решения подсказка не бралась) |
| `streak_3` | серия 3 дня |
| `module_done` | завершены все уроки одного модуля |
| `project_done` | завершён мини-проект (`POST /projects/:id/complete`) |

### `GET /stats` 🔒

**`200`:**

```json
{
  "data": {
    "xp": 215, "level": 3, "xpToNextLevel": 235,
    "streakCurrent": 2, "streakBest": 4,
    "todayXp": 23, "dailyGoalXp": 30
  }
}
```

- `streakCurrent` — как в `GET /auth/me`: `0`, если серия прервана.

Ошибки: `401 UNAUTHORIZED`.

### `GET /achievements` 🔒

**`200`:** весь каталог, полученные отмечены:

```json
{
  "data": [
    { "code": "first_lesson", "title": "Первый шаг", "description": "Завершите первый урок.", "icon": "🚀", "earned": true, "earnedAt": "2026-12-03T10:15:00.000Z" },
    { "code": "first_code", "title": "Первый код", "description": "Решите первую задачу на написание кода.", "icon": "💻", "earned": false, "earnedAt": null }
  ]
}
```

- Порядок — порядок каталога (seed). `earnedAt` — ISO-время или `null`.

Ошибки: `401 UNAUTHORIZED`.

## AI Mentor (реализовано в B8, чат и офлайн-режим — после B10)

AI-наставник (цепочка моделей: Groq → Gemini → Claude, с автоматическим переключением, если у одной исчерпан лимит) отвечает на языке запроса (`Accept-Language`: `ky`, `ru` или `en`; модель получает условие и теорию уже на этом языке), для новичка, и **не выдаёт готовое решение**. Он видит условие задания, открытые тесты, код и ошибку ученика; правильный ответ и скрытые тесты ему не передаются. Если модель всё же написала решение сама (ответ совпадает с эталоном задания), сервер такой ответ не отдаёт — ученик получает заранее написанную подсказку с `source: "fallback"`. Каждый ответ сопровождается `disclaimer` — его нужно показывать рядом с ответом.

**Наставник отвечает всегда.** Если AI не настроен на сервере или не ответил (ошибка, таймаут ~15 с, отказ), ответ приходит из офлайн-режима (`source: "fallback"`): заранее написанные подсказки, разбор частых ошибок JavaScript по тексту ошибки (ReferenceError, TypeError, SyntaxError, бесконечный цикл…), простые проверки кода (нет `return`, `=` вместо `===` в `if`, незакрытые скобки), подходящий абзац теории урока и короткий словарь базовых тем — всё на языке запроса. Ответ офлайн-режима проще ответа модели — фронтенду стоит показать это пометкой по `source`.

### `POST /mentor/hint` 🔒

Тело:

```json
{ "exerciseId": 12, "code": "function sum(a, b) { return a - b }", "error": "Пройдено тестов: 0 из 3." }
```

- `exerciseId` — обязательно, целое положительное.
- `code` — необязательно, текущий код / ответ ученика, до 20 000 символов.
- `error` — необязательно, сообщение об ошибке или результат проверки, до 2 000 символов.

**`200`:**

```json
{
  "data": {
    "hint": "Посмотри, какой знак стоит между a и b…",
    "level": 1,
    "source": "ai",
    "disclaimer": "Ответ AI-наставника может содержать ошибки — проверяйте его."
  }
}
```

- `level` — насколько подсказка подробная: `1` — направление, `2` — конкретнее, `3` — почти решение (но не готовый код целиком). Растёт с каждым запросом подсказки по этому заданию: 1-й → 1, 2-й → 2, 3-й и дальше → 3.
- `source` — `"ai"` или `"fallback"` (офлайн-режим: что значит ошибка из `error`, замечания к `code` и заранее написанная подсказка уровня).
- Каждый запрос записывается как использование подсказки: задание, решённое после подсказки, даёт XP **без** бонуса ×1,5 и не считается для `no_hints_5` (раздел «Геймификация»).

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 LESSON_LOCKED`, `403 MENTOR_DISABLED` (задание Code Arena), `404 NOT_FOUND`, `429 RATE_LIMITED`.

### `POST /mentor/explain` 🔒

Тело — хотя бы одно из полей:

```json
{ "lessonId": 3, "topic": "чем let отличается от const", "code": "const x = 1;\nx = 2;" }
```

- `lessonId` — урок, по теме которого объяснить (теория урока передаётся AI; в офлайн-режиме из неё берётся абзац, подходящий к `topic`). Действуют те же правила доступа, что у `GET /lessons/:id`.
- `topic` — вопрос или тема своими словами, 1–500 символов.
- `code` — код, который нужно объяснить по шагам, до 20 000 символов.

**`200`:**

```json
{ "data": { "explanation": "Представь, что переменная — это коробка…", "source": "ai", "disclaimer": "Ответ AI-наставника может содержать ошибки — проверяйте его." } }
```

`source` — `"ai"` или `"fallback"` (офлайн-режим). `503` больше не возвращается.

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 LESSON_LOCKED`, `404 NOT_FOUND` (урока нет), `429 RATE_LIMITED`.

### `POST /mentor/chat` 🔒

Диалог с наставником: свободные вопросы по уроку, заданию, своему коду и ошибкам. Сервер историю **не хранит** — клиент присылает последние реплики сам и добавляет к ним ответ.

Тело:

```json
{
  "message": "Почему у меня undefined?",
  "history": [
    { "role": "user", "content": "Привет, я застрял на задании" },
    { "role": "assistant", "content": "Давай разберёмся. Что выводит твой код?" }
  ],
  "exerciseId": 12,
  "code": "function sum(a, b) { console.log(a + b) }"
}
```

- `message` — обязательно, новый вопрос, 1–2 000 символов.
- `history` — необязательно, до 10 предыдущих реплик: начинается с `user`, роли чередуются (`user` / `assistant`), последняя — `assistant`; каждая 1–4 000 символов.
- `exerciseId` **или** `lessonId` — необязательно, контекст (не оба сразу). С `exerciseId` наставник видит условие и открытые тесты задания и теорию его урока; с `lessonId` — теорию урока. Правила доступа — как у `GET /lessons/:id`.
- `code` — необязательно, текущий код ученика, до 20 000 символов.

**`200`:**

```json
{ "data": { "reply": "Функция печатает сумму, но не возвращает её…", "source": "ai", "disclaimer": "Ответ AI-наставника может содержать ошибки — проверяйте его." } }
```

- По заданию наставник ведёт наводящими вопросами и **не пишет готовое решение**.
- Вопрос с `exerciseId` — это помощь с заданием: он один раз записывается как использование подсказки (задание после этого даёт XP без бонуса ×1,5). Уровень `/mentor/hint` чат не повышает. Вопросы по уроку и без контекста подсказкой не считаются.
- Чтобы продолжить диалог, добавьте в `history` свой `message` и полученный `reply` (храните не больше 10 последних реплик).

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 LESSON_LOCKED`, `403 MENTOR_DISABLED` (задание Code Arena), `404 NOT_FOUND`, `429 RATE_LIMITED`.

## Мини-проекты (реализовано в B9)

Все эндпоинты 🔒. Проект — несколько функций, которые проверяются тестами в той же песочнице, что и задания с кодом (раздел «Проверка кода»). Проект открывается, когда пройдены все уроки его модуля (`requiredModule`); у проекта без модуля — сразу.

### Объекты

**Project** (в списке)

```json
{
  "id": 1, "slug": "quiz-game", "title": "Quiz Game", "description": "Логика викторины…",
  "level": "beginner", "xpReward": 50, "position": 1,
  "requiredModule": { "id": 2, "title": "Условия" },
  "status": "available", "completedAt": null
}
```

| Поле | Значение |
|---|---|
| `status` | `locked` — модуль `requiredModule` ещё не пройден; `available` — открыт, пользователь ещё не начинал; `in_progress` — начат (отмечен пункт чек-листа или была попытка сдачи); `completed` — сдан (все тесты прошли) |
| `requiredModule` | модуль, после которого открывается проект, или `null` |
| `completedAt` | ISO-время первой успешной сдачи или `null` |

**ProjectDetail** — Project и ещё:

```json
{
  "checklist": [{ "text": "checkAnswer(correct, given) сравнивает ответы…", "done": true }],
  "starterCode": "function checkAnswer(correct, given) {\n  // Ваш код\n}\n…",
  "tests": [{ "name": "7 из 10 → 70%", "call": "scorePercent(7, 10)", "expected": 70 }],
  "submittedCode": null
}
```

- `checklist` — пошаговые требования; `done` — отметки пользователя (на сдачу не влияют, это памятка для ученика).
- `tests` — тесты проекта (скрытых тестов у проектов нет).
- `submittedCode` — последний сданный код: пока проект не завершён — код последней попытки; после завершения — код последней **успешной** сдачи (для портфолио). `null` — сдач не было.

### `GET /projects` 🔒

**`200`:** `{ "data": [Project] }` — по `position`. Завершённые проекты (`status: "completed"`) — это список проектов для профиля / портфолио.

Ошибки: `401 UNAUTHORIZED`.

### `GET /projects/:id` 🔒

**`200`:** `{ "data": ProjectDetail }`. Закрытый проект тоже можно открыть (посмотреть, что впереди), но не отмечать и не сдавать.

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `404 NOT_FOUND`.

### `PATCH /projects/:id/checklist` 🔒

Тело: `{ "done": [true, false, true] }` — отметка для **каждого** пункта `checklist` по порядку (длина массива = числу пунктов, иначе `400 VALIDATION_ERROR` с `path` `body.done`). Проект становится `in_progress`, если ещё не был начат.

**`200`:** `{ "data": ProjectDetail }`.

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 PROJECT_LOCKED`, `404 NOT_FOUND`.

### `POST /projects/:id/complete` 🔒

Тело: `{ "code": "function checkAnswer(…) {…}" }` — JavaScript, 1–20 000 символов. Код выполняется в песочнице с тестами проекта — правила и ограничения те же, что в разделе «Проверка кода».

**`200`:**

```json
{
  "data": {
    "status": "passed", "passed": true, "feedback": "Все тесты пройдены!",
    "tests": [{ "name": "7 из 10 → 70%", "passed": true, "hidden": false, "expected": 70, "actual": 70 }],
    "output": "",
    "projectCompleted": true, "xpAwarded": 50, "levelUp": true,
    "newAchievements": [{ "code": "project_done", "title": "…", "description": "…", "icon": "…" }]
  }
}
```

- `status`, `passed`, `feedback`, `tests`, `output` — как у `POST /exercises/:id/submit` для кода.
- `projectCompleted` — `true`, если **эта** сдача впервые завершила проект. Повторная успешная сдача → `false`, XP `0`.
- `xpAwarded` — `xpReward` проекта за первое завершение (без бонусов). Успешная сдача засчитывает день серии.
- Неуспешная сдача не меняет `completed`-статус уже завершённого проекта.

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 PROJECT_LOCKED`, `404 NOT_FOUND`, `503 SANDBOX_BUSY`.

## Code Arena (реализовано в B9)

Все эндпоинты 🔒. Самостоятельные задачи на код **без подсказок AI-наставника** (`POST /mentor/hint` и `POST /mentor/chat` с задачей Arena → `403 MENTOR_DISABLED`), с открытыми и скрытыми тестами. Задачи Arena не входят в уроки (`lessonId: null`) и доступны сразу, без прохождения курса. Решение — тем же `POST /exercises/:id/submit`; после решения или 3 попыток открывается разбор.

### `GET /arena` 🔒

**`200`:** `{ "data": [ArenaTask] }` — по `position`. ArenaTask — это Exercise (`lessonId: null`, `type` — `code` или `fix_bug`) и ещё:

```json
{ "solved": false, "attempts": 2, "reviewAvailable": false }
```

- `solved` — есть хотя бы одна верная попытка; `attempts` — число всех попыток; `reviewAvailable` — можно открыть разбор (`solved` или `attempts` ≥ 3).

Ошибки: `401 UNAUTHORIZED`.

### Задачи Arena в общих эндпоинтах

- `GET /exercises/:id` — отдаёт задачу Arena (`lessonId: null`).
- `POST /exercises/:id/submit` — как для кода; `lessonCompleted` всегда `false`. XP — по правилам раздела «Геймификация»; подсказок в Arena нет, поэтому первое верное решение всегда даёт ×1,5.

### `GET /exercises/:id/review` 🔒

Разбор задачи Arena: эталонное решение, объяснение и все тесты, включая скрытые (у скрытых здесь — настоящие названия и условия). Доступен, если задача решена или сделано не меньше 3 попыток.

**`200`:**

```json
{
  "data": {
    "exerciseId": 37,
    "solution": "function fizzBuzz(n) { … }",
    "explanation": "Сначала проверяем делимость на 15…",
    "tests": [
      { "name": "fizzBuzz(3) = \"Fizz\"", "call": "fizzBuzz(3)", "expected": "Fizz", "hidden": false },
      { "name": "fizzBuzz(30) = \"FizzBuzz\"", "call": "fizzBuzz(30)", "expected": "FizzBuzz", "hidden": true }
    ]
  }
}
```

Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 REVIEW_LOCKED` (задача не решена и попыток меньше 3), `404 NOT_FOUND` (нет задания или это не задача Arena — у заданий уроков разбора нет).

## Админка (MVP, миграция 012)

Все эндпоинты — 🔒 и только для роли `admin`; остальным `403 FORBIDDEN`. Роль проверяется сервером дважды: в сервисе и в SECURITY DEFINER-функциях БД (`admin_overview`, `admin_list_users`, `admin_set_course_published`), которые без роли бросают ошибку. Редактора уроков нет.

### `GET /admin/overview` 🔒

**`200`:**

```json
{ "data": {
  "users": { "total": 42, "admins": 1, "newLast7Days": 5, "activeToday": 3 },
  "courses": { "total": 2, "published": 1, "drafts": 1 },
  "lessons": 12,
  "submissions": 380
} }
```

`activeToday` — у кого `last_active_date` равна текущей дате сервера БД.

### `GET /admin/users?limit&offset` 🔒

`limit` 1…100 (по умолчанию 50), `offset` ≥ 0 (по умолчанию 0). Новые — первыми.

**`200`:** `{ "data": AdminUser[], "meta": { "total": 42, "limit": 50, "offset": 0 } }`, где `AdminUser` — `{ id, email, name, role, createdAt, xp, level, lastActiveDate }` (`lastActiveDate` — `YYYY-MM-DD` или `null`).

Ошибки: `400 VALIDATION_ERROR`, `401`, `403 FORBIDDEN`.

### `GET /admin/courses` 🔒

Все курсы, включая черновики. **`200`:** `{ "data": AdminCourse[] }`, `AdminCourse` — `{ id, slug, title, level, status: "draft" | "published", modules, lessons }` (`title` — на языке запроса).

### `PATCH /admin/courses/:id` 🔒

Тело: `{ "published": true | false }`. Снятый с публикации курс (`draft`) сразу пропадает у студентов из `GET /courses`, а `GET /courses/:id` и уроки курса отвечают `404`; прогресс студентов не удаляется.

**`200`:** `{ "data": AdminCourse }` — курс после изменения.

Ошибки: `400 VALIDATION_ERROR`, `401`, `403 FORBIDDEN`, `404 NOT_FOUND`.

## Запланировано (не реализовано)

Все маршруты из плана реализованы. Новые эндпоинты сначала описываются здесь, затем реализуются.

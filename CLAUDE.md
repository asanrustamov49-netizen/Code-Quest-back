@AGENTS.md

## Для Claude Code

- Отвечай пользователю на русском.
- Работа идёт по [docs/PLAN.md](docs/PLAN.md), задачи B0–B10 по порядку.
- Перед фичей — `superpowers:brainstorming` / `superpowers:writing-plans`; при реализации — `superpowers:test-driven-development`; перед «готово» — `superpowers:verification-before-completion`.
- AI Mentor делается на Claude API — перед кодом загрузи скилл `claude-api` и возьми актуальный id модели оттуда.
- Не создавай файлы «на всякий случай» в `utils/` — сначала найди подходящую папку по таблице из AGENTS.md.
- Frontend — в отдельном репозитории; здесь его не трогать. Всё, что нужно фронту, — в [docs/API.md](docs/API.md).

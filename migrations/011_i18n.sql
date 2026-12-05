-- Up Migration
-- ============================================================================
-- Три языка API (ky / ru / en).
--
-- Переводы учебного контента — колонка translations jsonb в таблицах контента:
--   { "ky": { "title": "…", … }, "en": { … } }
-- Русский текст остаётся в обычных колонках (title, prompt, …) и служит запасным:
-- нет перевода поля → API отдаёт русский. Код, ответы и тесты не переводятся.
-- Состав полей по таблицам — seeds/types.ts (ContentTranslation). Заполняет seed.
--
-- Права: на таблицы контента у codequest_app уже SELECT на всю таблицу (миграция 003) —
-- новая колонка читается без нового GRANT. Пользователь может менять свой язык:
-- UPDATE (locale) на user_profiles (политика self_update — из миграции 003).
-- ============================================================================

ALTER TABLE courses      ADD COLUMN translations jsonb NOT NULL DEFAULT '{}';
ALTER TABLE modules      ADD COLUMN translations jsonb NOT NULL DEFAULT '{}';
ALTER TABLE lessons      ADD COLUMN translations jsonb NOT NULL DEFAULT '{}';
ALTER TABLE exercises    ADD COLUMN translations jsonb NOT NULL DEFAULT '{}';
ALTER TABLE achievements ADD COLUMN translations jsonb NOT NULL DEFAULT '{}';
ALTER TABLE projects     ADD COLUMN translations jsonb NOT NULL DEFAULT '{}';

-- Язык профиля: только поддерживаемые API. До этой миграции locale менять было нельзя
-- (не было UPDATE), поэтому во всех строках — значение по умолчанию 'ru'.
ALTER TABLE user_profiles ADD CONSTRAINT user_profiles_locale_check CHECK (locale IN ('ky', 'ru', 'en'));

GRANT UPDATE (locale) ON user_profiles TO codequest_app;


-- Down Migration

REVOKE UPDATE (locale) ON user_profiles FROM codequest_app;
ALTER TABLE user_profiles DROP CONSTRAINT user_profiles_locale_check;

ALTER TABLE projects     DROP COLUMN translations;
ALTER TABLE achievements DROP COLUMN translations;
ALTER TABLE exercises    DROP COLUMN translations;
ALTER TABLE lessons      DROP COLUMN translations;
ALTER TABLE modules      DROP COLUMN translations;
ALTER TABLE courses      DROP COLUMN translations;

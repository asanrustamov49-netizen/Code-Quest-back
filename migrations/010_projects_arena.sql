-- Up Migration

-- B9 (мини-проекты и Code Arena).
--
-- 1. Задачи Code Arena не входят в уроки: lesson_id у них NULL. Задание без урока допустимо
--    только с arena = true — у обычного задания урок по-прежнему обязателен.
-- 2. user_projects.submitted_code — последний сданный код проекта (возобновить работу, портфолио).
-- 3. Права роли приложения на user_projects — только свои строки.

ALTER TABLE exercises ALTER COLUMN lesson_id DROP NOT NULL;
ALTER TABLE exercises ADD CONSTRAINT exercises_lesson_or_arena_check CHECK (lesson_id IS NOT NULL OR arena);

ALTER TABLE user_projects ADD COLUMN submitted_code text;

GRANT SELECT (user_id, project_id, status, checklist_state, submitted_code, completed_at) ON user_projects TO codequest_app;
GRANT INSERT (user_id, project_id, status, checklist_state, submitted_code, completed_at) ON user_projects TO codequest_app;
GRANT UPDATE (status, checklist_state, submitted_code, completed_at) ON user_projects TO codequest_app;

CREATE POLICY self_select ON user_projects FOR SELECT TO codequest_app
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY self_insert ON user_projects FOR INSERT TO codequest_app
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY self_update ON user_projects FOR UPDATE TO codequest_app
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

-- Down Migration

-- Задачи Arena (lesson_id IS NULL) откат не удаляет: если они есть, SET NOT NULL упадёт —
-- сначала их нужно убрать вручную (вместе с попытками пользователей), это осознанное решение.

DROP POLICY IF EXISTS self_update ON user_projects;
DROP POLICY IF EXISTS self_insert ON user_projects;
DROP POLICY IF EXISTS self_select ON user_projects;

REVOKE UPDATE (status, checklist_state, submitted_code, completed_at) ON user_projects FROM codequest_app;
REVOKE INSERT (user_id, project_id, status, checklist_state, submitted_code, completed_at) ON user_projects FROM codequest_app;
REVOKE SELECT (user_id, project_id, status, checklist_state, submitted_code, completed_at) ON user_projects FROM codequest_app;

ALTER TABLE user_projects DROP COLUMN submitted_code;

ALTER TABLE exercises DROP CONSTRAINT exercises_lesson_or_arena_check;
ALTER TABLE exercises ALTER COLUMN lesson_id SET NOT NULL;

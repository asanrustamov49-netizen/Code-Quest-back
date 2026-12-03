-- Up Migration

-- B3 (GET /courses, GET /courses/:id): роль приложения читает пройденные уроки пользователя.
-- Только чтение и только колонки, которые использует courses.service; запись прогресса — B5.

GRANT SELECT (user_id, lesson_id, status) ON user_progress TO codequest_app;

CREATE POLICY self_select ON user_progress FOR SELECT TO codequest_app
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

-- Down Migration

DROP POLICY IF EXISTS self_select ON user_progress;
REVOKE SELECT (user_id, lesson_id, status) ON user_progress FROM codequest_app;

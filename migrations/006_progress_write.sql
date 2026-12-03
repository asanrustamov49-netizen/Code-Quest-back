-- Up Migration

-- B5 (прогресс): роль приложения
--   * читает свои попытки (решено ли задание) — только user_id, exercise_id, status;
--   * начинает и завершает урок в user_progress и читает время начала / завершения (lastLessonId).
-- attempts не используется кодом — прав на него нет. Удаления нет.

GRANT SELECT (user_id, exercise_id, status) ON submissions TO codequest_app;

CREATE POLICY self_select ON submissions FOR SELECT TO codequest_app
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

GRANT SELECT (started_at, completed_at) ON user_progress TO codequest_app;
GRANT INSERT (user_id, lesson_id, status, completed_at) ON user_progress TO codequest_app;
GRANT UPDATE (status, completed_at) ON user_progress TO codequest_app;

CREATE POLICY self_insert ON user_progress FOR INSERT TO codequest_app
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

CREATE POLICY self_update ON user_progress FOR UPDATE TO codequest_app
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

-- Down Migration

DROP POLICY IF EXISTS self_update ON user_progress;
DROP POLICY IF EXISTS self_insert ON user_progress;
REVOKE UPDATE (status, completed_at) ON user_progress FROM codequest_app;
REVOKE INSERT (user_id, lesson_id, status, completed_at) ON user_progress FROM codequest_app;
REVOKE SELECT (started_at, completed_at) ON user_progress FROM codequest_app;

DROP POLICY IF EXISTS self_select ON submissions;
REVOKE SELECT (user_id, exercise_id, status) ON submissions FROM codequest_app;

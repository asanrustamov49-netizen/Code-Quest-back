-- Up Migration

-- B4 (POST /exercises/:id/submit): роль приложения записывает попытку пользователя.
-- Только INSERT и только колонки, которые пишет exercises.service; чтения нет (RETURNING не используется).
-- result (результаты тестов) — B6, used_hint — B8.

GRANT INSERT (user_id, exercise_id, answer, status) ON submissions TO codequest_app;

CREATE POLICY self_insert ON submissions FOR INSERT TO codequest_app
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

-- Down Migration

DROP POLICY IF EXISTS self_insert ON submissions;
REVOKE INSERT (user_id, exercise_id, answer, status) ON submissions FROM codequest_app;

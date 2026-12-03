-- Up Migration

-- B8 (AI Mentor): каждый запрос подсказки записывается в hint_usage — от этого зависят
-- уровень следующей подсказки и бонус XP без подсказок (B7). Только своя строка; created_at —
-- по умолчанию now(). Без RETURNING (читать можно только user_id, exercise_id — миграция 008).

GRANT INSERT (user_id, exercise_id) ON hint_usage TO codequest_app;

CREATE POLICY self_insert ON hint_usage FOR INSERT TO codequest_app
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

-- Down Migration

DROP POLICY IF EXISTS self_insert ON hint_usage;
REVOKE INSERT (user_id, exercise_id) ON hint_usage FROM codequest_app;

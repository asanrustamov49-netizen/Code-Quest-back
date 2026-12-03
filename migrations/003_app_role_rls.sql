-- Up Migration
-- ============================================================================
-- Роль приложения codequest_app и RLS-политики под JWT-авторизацию API.
--
-- Схема доступа:
-- - миграции и seed работают владельцем таблиц (DATABASE_URL) — как раньше;
-- - API в каждой транзакции переключается в codequest_app (db.withUserContext:
--   set_config('role', 'codequest_app', true)) и передаёт id пользователя из JWT в
--   app.user_id (set_config(..., true) — только на эту транзакцию);
-- - в production API подключается отдельной LOGIN-ролью (член codequest_app), без прав владельца.
--   LOGIN-роль с паролем создаётся вне миграций (README): пароль не должен попадать в git.
--
-- codequest_app — не владелец таблиц, без BYPASSRLS, поэтому RLS к ней применяется без FORCE.
-- Права — только под текущий код (B2). Остальные таблицы открываются миграциями своих эндпоинтов.
-- Политика на app.user_id защищает от ошибок в коде API, а не от утечки пароля роли:
-- подключившийся этой ролью может сам выставить app.user_id.
-- ============================================================================

-- Роли — объекты всего сервера: создаём, только если роли ещё нет (повторный up, общий тестовый сервер).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'codequest_app') THEN
    CREATE ROLE codequest_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$$;

-- Владелец (тот, кто применяет миграции) должен уметь SET ROLE codequest_app:
-- так API под строкой владельца (локальная разработка, тесты) всё равно работает под RLS.
-- В PostgreSQL 16+ создатель роли получает только ADMIN OPTION, без права SET — выдаём явно.
GRANT codequest_app TO CURRENT_USER;

GRANT USAGE ON SCHEMA public TO codequest_app;

-- Учебный контент — только чтение.
GRANT SELECT ON courses, modules, lessons, exercises, achievements, projects TO codequest_app;

-- Пользователи: password_hash не читается обычным SELECT (только через auth_user_by_email),
-- менять можно только имя, удалять нельзя.
GRANT SELECT (id, email, name, created_at) ON users TO codequest_app;
GRANT INSERT (id, email, password_hash, name) ON users TO codequest_app;
GRANT UPDATE (name) ON users TO codequest_app;

GRANT SELECT ON user_profiles TO codequest_app;
GRANT INSERT (user_id) ON user_profiles TO codequest_app;
GRANT UPDATE (avatar, timezone, daily_goal_xp, updated_at) ON user_profiles TO codequest_app;

GRANT SELECT ON user_stats TO codequest_app;
GRANT INSERT (user_id) ON user_stats TO codequest_app;

-- Политики. Текущий пользователь: nullif(current_setting('app.user_id', true), '')::uuid —
-- nullif нужен, потому что на переиспользованном соединении после сброса значение '' , а не NULL.
CREATE POLICY content_read ON courses      FOR SELECT TO codequest_app USING (true);
CREATE POLICY content_read ON modules      FOR SELECT TO codequest_app USING (true);
CREATE POLICY content_read ON lessons      FOR SELECT TO codequest_app USING (true);
CREATE POLICY content_read ON exercises    FOR SELECT TO codequest_app USING (true);
CREATE POLICY content_read ON achievements FOR SELECT TO codequest_app USING (true);
CREATE POLICY content_read ON projects     FOR SELECT TO codequest_app USING (true);

CREATE POLICY self_select ON users FOR SELECT TO codequest_app
  USING (id = nullif(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY self_insert ON users FOR INSERT TO codequest_app
  WITH CHECK (id = nullif(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY self_update ON users FOR UPDATE TO codequest_app
  USING (id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.user_id', true), '')::uuid);

CREATE POLICY self_select ON user_profiles FOR SELECT TO codequest_app
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY self_insert ON user_profiles FOR INSERT TO codequest_app
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY self_update ON user_profiles FOR UPDATE TO codequest_app
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

CREATE POLICY self_select ON user_stats FOR SELECT TO codequest_app
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY self_insert ON user_stats FOR INSERT TO codequest_app
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

-- Вход: поиск пользователя по email до того, как известен его id. SECURITY DEFINER выполняется
-- с правами владельца функции (владельца таблиц), поэтому видит строку, скрытую от codequest_app.
-- search_path закреплён, вызывать может только codequest_app (у PUBLIC право EXECUTE отозвано).
CREATE FUNCTION auth_user_by_email(p_email text)
RETURNS TABLE (id uuid, email text, name text, created_at timestamptz, password_hash text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT u.id, u.email, u.name, u.created_at, u.password_hash
    FROM public.users u
   WHERE u.email = p_email
$$;

REVOKE ALL ON FUNCTION auth_user_by_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_user_by_email(text) TO codequest_app;

-- Роли Supabase Data API: на случай прав по умолчанию на функции (на обычном PostgreSQL ролей нет).
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION auth_user_by_email(text) FROM %I', r);
    END IF;
  END LOOP;
END
$$;

-- Down Migration
-- Роль codequest_app и членство в ней НЕ удаляются: роли — объекты всего сервера,
-- от неё могут зависеть LOGIN-роли (codequest_api). Удалять вручную (README).
DROP FUNCTION auth_user_by_email(text);

DROP POLICY self_select ON user_stats;
DROP POLICY self_insert ON user_stats;
DROP POLICY self_select ON user_profiles;
DROP POLICY self_insert ON user_profiles;
DROP POLICY self_update ON user_profiles;
DROP POLICY self_select ON users;
DROP POLICY self_insert ON users;
DROP POLICY self_update ON users;
DROP POLICY content_read ON projects;
DROP POLICY content_read ON achievements;
DROP POLICY content_read ON exercises;
DROP POLICY content_read ON lessons;
DROP POLICY content_read ON modules;
DROP POLICY content_read ON courses;

REVOKE ALL ON users, user_profiles, user_stats FROM codequest_app;
REVOKE ALL ON courses, modules, lessons, exercises, achievements, projects FROM codequest_app;
REVOKE USAGE ON SCHEMA public FROM codequest_app;

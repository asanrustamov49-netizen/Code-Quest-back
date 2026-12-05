-- Up Migration
-- ============================================================================
-- Роль администратора (MVP админки).
--
-- users.role: 'student' (по умолчанию) или 'admin'. codequest_app может только ЧИТАТЬ свою роль
-- (self_select из 003): INSERT/UPDATE role не выдаются — через API роль не сменить и при
-- регистрации не задать. Назначает администратора только владелец БД (seed: ADMIN_USER_PASSWORD).
--
-- Админские операции идут через SECURITY DEFINER-функции: RLS не даёт codequest_app видеть
-- чужие строки users/user_stats и менять courses. Каждая функция САМА проверяет, что
-- app.user_id — администратор (is_app_admin), иначе insufficient_privilege. Проверка роли в
-- сервисе API — первый уровень, проверка в функции — второй (как RLS для обычных данных).
-- Статус курса — существующая колонка courses.is_published (001): черновик студентам не виден.
-- ============================================================================

ALTER TABLE users ADD COLUMN role text NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin'));
GRANT SELECT (role) ON users TO codequest_app;

CREATE FUNCTION is_app_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
     WHERE u.id = nullif(current_setting('app.user_id', true), '')::uuid
       AND u.role = 'admin'
  )
$$;

CREATE FUNCTION admin_overview()
RETURNS TABLE (users_total bigint, admins_total bigint, users_new_7d bigint, active_today bigint,
               courses_total bigint, courses_published bigint, lessons_total bigint, submissions_total bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT
    (SELECT count(*) FROM public.users),
    (SELECT count(*) FROM public.users WHERE role = 'admin'),
    (SELECT count(*) FROM public.users WHERE created_at > now() - interval '7 days'),
    (SELECT count(*) FROM public.user_stats WHERE last_active_date = current_date),
    (SELECT count(*) FROM public.courses),
    (SELECT count(*) FROM public.courses WHERE is_published),
    (SELECT count(*) FROM public.lessons),
    (SELECT count(*) FROM public.submissions);
END
$$;

CREATE FUNCTION admin_list_users(p_limit integer, p_offset integer)
RETURNS TABLE (id uuid, email text, name text, role text, created_at timestamptz,
               xp integer, level integer, last_active_date date, total bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
    SELECT u.id, u.email, u.name, u.role, u.created_at,
           coalesce(s.xp, 0), coalesce(s.level, 1), s.last_active_date,
           count(*) OVER ()
      FROM public.users u
      LEFT JOIN public.user_stats s ON s.user_id = u.id
     ORDER BY u.created_at DESC, u.id
     LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0);
END
$$;

CREATE FUNCTION admin_set_course_published(p_course_id integer, p_published boolean)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.courses SET is_published = p_published WHERE id = p_course_id;
  RETURN FOUND;
END
$$;

DO $$
DECLARE
  fn text;
  r text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['is_app_admin()', 'admin_overview()', 'admin_list_users(integer, integer)', 'admin_set_course_published(integer, boolean)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO codequest_app', fn);
    -- Supabase выдаёт EXECUTE своим ролям по умолчанию — забираем, как в 003.
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', fn, r);
      END IF;
    END LOOP;
  END LOOP;
END
$$;

-- Down Migration
DROP FUNCTION admin_set_course_published(integer, boolean);
DROP FUNCTION admin_list_users(integer, integer);
DROP FUNCTION admin_overview();
DROP FUNCTION is_app_admin();
REVOKE SELECT (role) ON users FROM codequest_app;
ALTER TABLE users DROP COLUMN role;

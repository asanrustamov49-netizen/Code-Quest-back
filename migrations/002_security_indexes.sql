-- Up Migration

-- ============================================================================
-- 1. Закрываем таблицы от Supabase Data API (PostgREST).
--
-- В Supabase роли anon / authenticated / service_role получают права на всё, что роль
-- postgres создаёт в схеме public. Data API открыт по публичному anon-ключу, значит без этой
-- миграции можно было бы читать users.password_hash. Data API мы не используем: frontend и
-- Flutter ходят только в Express API, а backend подключается к БД ролью-владельцем таблиц.
--
-- RLS включаем БЕЗ политик (запрет по умолчанию для всех, кроме владельца) и без FORCE:
-- владелец таблиц — роль из DATABASE_URL, под которой работают API, миграции и seed.
-- Это временная защита: политики под нашу JWT-авторизацию проектируются отдельно.
-- ============================================================================

ALTER TABLE users             ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles     ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses           ENABLE ROW LEVEL SECURITY;
ALTER TABLE modules           ENABLE ROW LEVEL SECURITY;
ALTER TABLE lessons           ENABLE ROW LEVEL SECURITY;
ALTER TABLE exercises         ENABLE ROW LEVEL SECURITY;
ALTER TABLE submissions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_progress     ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_stats        ENABLE ROW LEVEL SECURITY;
ALTER TABLE achievements      ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects          ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_projects     ENABLE ROW LEVEL SECURITY;
ALTER TABLE hint_usage        ENABLE ROW LEVEL SECURITY;

-- Отзываем права у ролей Data API на существующие объекты public (включая pgmigrations
-- и identity-последовательности) и на объекты, которые текущая роль создаст в public потом.
-- service_role обходит RLS, поэтому у неё права тоже отзываются: backend её не использует.
-- На обычном PostgreSQL (локально, в тестах) этих ролей нет — блок ничего не делает.
DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;

-- ============================================================================
-- 2. Индексы для внешних ключей, у которых колонка FK не стоит первой ни в одном индексе.
-- Ускоряют каскадное удаление/SET NULL родителя и выборки «по заданию / уроку / проекту».
-- ============================================================================

CREATE INDEX submissions_exercise_id_idx              ON submissions (exercise_id);
CREATE INDEX user_progress_lesson_id_idx              ON user_progress (lesson_id);
CREATE INDEX user_achievements_achievement_id_idx     ON user_achievements (achievement_id);
CREATE INDEX user_projects_project_id_idx             ON user_projects (project_id);
CREATE INDEX hint_usage_exercise_id_idx               ON hint_usage (exercise_id);
CREATE INDEX lessons_prerequisite_lesson_id_idx       ON lessons (prerequisite_lesson_id);
CREATE INDEX projects_required_module_id_idx          ON projects (required_module_id);


-- Down Migration

DROP INDEX projects_required_module_id_idx;
DROP INDEX lessons_prerequisite_lesson_id_idx;
DROP INDEX hint_usage_exercise_id_idx;
DROP INDEX user_projects_project_id_idx;
DROP INDEX user_achievements_achievement_id_idx;
DROP INDEX user_progress_lesson_id_idx;
DROP INDEX submissions_exercise_id_idx;

-- Права anon / authenticated / service_role намеренно НЕ возвращаются: откат миграции
-- не должен снова открывать таблицы через Data API. Default privileges тоже не меняются.

ALTER TABLE hint_usage        DISABLE ROW LEVEL SECURITY;
ALTER TABLE user_projects     DISABLE ROW LEVEL SECURITY;
ALTER TABLE projects          DISABLE ROW LEVEL SECURITY;
ALTER TABLE user_achievements DISABLE ROW LEVEL SECURITY;
ALTER TABLE achievements      DISABLE ROW LEVEL SECURITY;
ALTER TABLE user_stats        DISABLE ROW LEVEL SECURITY;
ALTER TABLE user_progress     DISABLE ROW LEVEL SECURITY;
ALTER TABLE submissions       DISABLE ROW LEVEL SECURITY;
ALTER TABLE exercises         DISABLE ROW LEVEL SECURITY;
ALTER TABLE lessons           DISABLE ROW LEVEL SECURITY;
ALTER TABLE modules           DISABLE ROW LEVEL SECURITY;
ALTER TABLE courses           DISABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles     DISABLE ROW LEVEL SECURITY;
ALTER TABLE users             DISABLE ROW LEVEL SECURITY;

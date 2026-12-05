import type { PoolClient } from "pg";
import type { Db } from "../src/plugins/db";
import { achievements } from "./achievements";
import { arenaExercises } from "./arena";
import { javascriptCourse } from "./course-js";
import { exerciseHints } from "./hints";
import { translationsFor } from "./i18n";
import { projects } from "./projects";
import type { AchievementSeed, ArenaExerciseSeed, CourseSeed, ExerciseSeed, ProjectSeed } from "./types";

export type SeedSummary = {
  courses: number;
  modules: number;
  lessons: number;
  exercises: number;
  /** Задачи Code Arena (вне уроков). */
  arena: number;
  achievements: number;
  projects: number;
};

/**
 * Идемпотентно записывает учебный контент: upsert по slug / code в одной транзакции.
 * Повторный запуск не создаёт дубликатов, сохраняет id и возвращает данные к состоянию из seed-файлов.
 * Пользовательские таблицы (users, submissions, …) не трогает.
 */
export async function seedDatabase(db: Db): Promise<SeedSummary> {
  return db.withTransaction(async (client) => {
    const summary: SeedSummary = { courses: 0, modules: 0, lessons: 0, exercises: 0, arena: 0, achievements: 0, projects: 0 };

    const moduleIds = await upsertCourse(client, javascriptCourse, summary);

    for (const [index, exercise] of arenaExercises.entries()) {
      await upsertExercise(client, null, exercise, index + 1, true);
      summary.arena++;
    }

    for (const achievement of achievements) {
      await upsertAchievement(client, achievement);
      summary.achievements++;
    }

    for (const [index, project] of projects.entries()) {
      await upsertProject(client, project, index + 1, moduleIds);
      summary.projects++;
    }

    return summary;
  });
}

/** Возвращает карту slug модуля → id (нужна проектам). */
async function upsertCourse(client: PoolClient, course: CourseSeed, summary: SeedSummary): Promise<Map<string, number>> {
  const courseId = await upsertReturningId(
    client,
    `insert into courses (slug, title, description, language, level, is_published, translations)
     values ($1, $2, $3, $4, $5, true, $6::jsonb)
     on conflict (slug) do update set
       title = excluded.title, description = excluded.description, language = excluded.language,
       level = excluded.level, is_published = excluded.is_published, translations = excluded.translations
     returning id`,
    [course.slug, course.title, course.description, course.language, course.level, toJson(translationsFor("courses", course.slug))],
  );
  summary.courses++;

  const moduleIds = new Map<string, number>();

  for (const [moduleIndex, module] of course.modules.entries()) {
    const moduleId = await upsertReturningId(
      client,
      `insert into modules (course_id, slug, title, description, position, translations)
       values ($1, $2, $3, $4, $5, $6::jsonb)
       on conflict (slug) do update set
         course_id = excluded.course_id, title = excluded.title,
         description = excluded.description, position = excluded.position, translations = excluded.translations
       returning id`,
      [courseId, module.slug, module.title, module.description, moduleIndex + 1, toJson(translationsFor("modules", module.slug))],
    );
    moduleIds.set(module.slug, moduleId);
    summary.modules++;

    for (const [lessonIndex, lesson] of module.lessons.entries()) {
      const lessonId = await upsertReturningId(
        client,
        `insert into lessons (module_id, slug, title, content_md, position, prerequisite_lesson_id, xp_reward, translations)
         values ($1, $2, $3, $4, $5, null, $6, $7::jsonb)
         on conflict (slug) do update set
           module_id = excluded.module_id, title = excluded.title, content_md = excluded.content_md,
           position = excluded.position, prerequisite_lesson_id = excluded.prerequisite_lesson_id,
           xp_reward = excluded.xp_reward, translations = excluded.translations
         returning id`,
        [moduleId, lesson.slug, lesson.title, lesson.contentMd, lessonIndex + 1, lesson.xpReward, toJson(translationsFor("lessons", lesson.slug))],
      );
      summary.lessons++;

      for (const [exerciseIndex, exercise] of lesson.exercises.entries()) {
        await upsertExercise(client, lessonId, exercise, exerciseIndex + 1);
        summary.exercises++;
      }
    }
  }

  return moduleIds;
}

async function upsertExercise(
  client: PoolClient,
  lessonId: number | null,
  exercise: ExerciseSeed | ArenaExerciseSeed,
  position: number,
  arena = false,
) {
  const starterCode = "starterCode" in exercise ? exercise.starterCode : null;
  // options = варианты ответа (choice / concept) + заранее написанные подсказки AI-наставника (B8).
  // У задач Arena подсказок нет (ТЗ 3.9).
  const hints = arena ? undefined : exerciseHints[exercise.slug];
  const choices = "options" in exercise ? exercise.options : {};
  const options = hints || "options" in exercise ? { ...choices, ...(hints ? { hints } : {}) } : null;
  const tests = "tests" in exercise ? exercise.tests : null;

  await client.query(
    `insert into exercises (lesson_id, slug, type, prompt, starter_code, options, answer, tests, xp_reward, position, arena, translations)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9, $10, $11, $12::jsonb)
     on conflict (slug) do update set
       lesson_id = excluded.lesson_id, type = excluded.type, prompt = excluded.prompt,
       starter_code = excluded.starter_code, options = excluded.options, answer = excluded.answer,
       tests = excluded.tests, xp_reward = excluded.xp_reward, position = excluded.position,
       arena = excluded.arena, translations = excluded.translations`,
    [
      lessonId,
      exercise.slug,
      exercise.type,
      exercise.prompt,
      starterCode,
      toJson(options),
      toJson(exercise.answer),
      toJson(tests),
      exercise.xpReward,
      position,
      arena,
      // Переводы условия, вариантов, имён тестов, разбора Arena и подсказок (ky / en).
      toJson(translationsFor("exercises", exercise.slug)),
    ],
  );
}

async function upsertAchievement(client: PoolClient, achievement: AchievementSeed) {
  await client.query(
    `insert into achievements (code, title, description, icon, criteria, translations)
     values ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
     on conflict (code) do update set
       title = excluded.title, description = excluded.description,
       icon = excluded.icon, criteria = excluded.criteria, translations = excluded.translations`,
    [
      achievement.code,
      achievement.title,
      achievement.description,
      achievement.icon,
      toJson(achievement.criteria),
      toJson(translationsFor("achievements", achievement.code)),
    ],
  );
}

async function upsertProject(
  client: PoolClient,
  project: ProjectSeed,
  position: number,
  moduleIds: Map<string, number>,
) {
  const requiredModuleId = moduleIds.get(project.requiredModuleSlug);
  if (requiredModuleId === undefined) {
    throw new Error(`Проект ${project.slug}: модуль ${project.requiredModuleSlug} не найден в seed курса`);
  }

  await client.query(
    `insert into projects (slug, title, description, level, required_module_id, checklist, starter_code, tests, xp_reward, position, translations)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10, $11::jsonb)
     on conflict (slug) do update set
       title = excluded.title, description = excluded.description, level = excluded.level,
       required_module_id = excluded.required_module_id, checklist = excluded.checklist,
       starter_code = excluded.starter_code, tests = excluded.tests,
       xp_reward = excluded.xp_reward, position = excluded.position, translations = excluded.translations`,
    [
      project.slug,
      project.title,
      project.description,
      project.level,
      requiredModuleId,
      toJson(project.checklist),
      project.starterCode,
      toJson(project.tests),
      project.xpReward,
      position,
      toJson(translationsFor("projects", project.slug)),
    ],
  );
}

async function upsertReturningId(client: PoolClient, sql: string, params: unknown[]): Promise<number> {
  const result = await client.query<{ id: number }>(sql, params);
  const row = result.rows[0];
  if (!row) {
    throw new Error("upsert не вернул id");
  }
  return row.id;
}

/** pg превращает JS-массивы в массивы PostgreSQL, поэтому jsonb передаём строкой JSON. */
function toJson(value: unknown): string | null {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

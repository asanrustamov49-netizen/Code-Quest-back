import type { ContentTranslation } from "../types";
import { courseEn } from "./en/course";
import { hintsEn } from "./en/hints";
import { achievementsEn, arenaEn, projectsEn } from "./en/other";

/** Перевод контента (en): курс, подсказки, задачи Arena, достижения, проекты. */
export const en: ContentTranslation = {
  courses: courseEn.courses,
  modules: courseEn.modules,
  lessons: courseEn.lessons,
  exercises: { ...courseEn.exercises, ...arenaEn },
  hints: hintsEn,
  achievements: achievementsEn,
  projects: projectsEn,
};

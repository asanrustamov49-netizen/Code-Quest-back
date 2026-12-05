import type { ContentTranslation } from "../types";
import { courseKy } from "./ky/course";
import { hintsKy } from "./ky/hints";
import { achievementsKy, arenaKy, projectsKy } from "./ky/other";

/** Перевод контента (ky): курс, подсказки, задачи Arena, достижения, проекты. */
export const ky: ContentTranslation = {
  courses: courseKy.courses,
  modules: courseKy.modules,
  lessons: courseKy.lessons,
  exercises: { ...courseKy.exercises, ...arenaKy },
  hints: hintsKy,
  achievements: achievementsKy,
  projects: projectsKy,
};

import type { AchievementSeed } from "./types";

/** Каталог достижений MVP (выдача — B7). `criteria.type` — что считать, `count` — сколько нужно. */
export const achievements: AchievementSeed[] = [
  {
    code: "first_lesson",
    title: "Первый шаг",
    description: "Завершите первый урок.",
    icon: "🚀",
    criteria: { type: "lessons_completed", count: 1 },
  },
  {
    code: "first_code",
    title: "Первый код",
    description: "Решите первую задачу на написание кода.",
    icon: "💻",
    criteria: { type: "code_exercises_solved", count: 1 },
  },
  {
    code: "no_hints_5",
    title: "Сам себе наставник",
    description: "Решите 5 заданий без подсказок AI.",
    icon: "🧠",
    criteria: { type: "solved_without_hints", count: 5 },
  },
  {
    code: "streak_3",
    title: "Три дня подряд",
    description: "Занимайтесь 3 дня подряд.",
    icon: "🔥",
    criteria: { type: "streak_days", count: 3 },
  },
  {
    code: "module_done",
    title: "Модуль пройден",
    description: "Завершите все уроки одного модуля.",
    icon: "🏁",
    criteria: { type: "modules_completed", count: 1 },
  },
  {
    code: "project_done",
    title: "Первый проект",
    description: "Завершите первый мини-проект.",
    icon: "🏆",
    criteria: { type: "projects_completed", count: 1 },
  },
];

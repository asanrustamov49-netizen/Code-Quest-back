import type { Reward } from "./gamification";

export type Progress = {
  courseId: number;
  percent: number;
  /** id завершённых уроков курса в порядке курса. */
  completedLessons: number[];
  lastLessonId: number | null;
  /** Первый открытый незавершённый урок; `null` — курс пройден. */
  nextLessonId: number | null;
};

export type LessonCompleteResult = { lessonId: number; status: "completed"; nextLessonId: number | null } & Reward;

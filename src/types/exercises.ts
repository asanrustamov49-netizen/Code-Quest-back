import type { LessonStatus } from "./courses";

export type ExerciseType = "choice" | "concept" | "fill_blank" | "predict_output" | "code" | "fix_bug";

/** Открытый тест для кода (скрытые клиенту не передаются). */
export type PublicTestCase = { name: string; call: string; expected: unknown };

/** Задание для клиента: без `answer`, подсказок и скрытых тестов. */
export type Exercise = {
  id: number;
  lessonId: number;
  slug: string;
  type: ExerciseType;
  position: number;
  xpReward: number;
  prompt: string;
  starterCode: string | null;
  choices: string[] | null;
  tests: PublicTestCase[] | null;
};

export type Lesson = {
  id: number;
  courseId: number;
  moduleId: number;
  slug: string;
  title: string;
  position: number;
  xpReward: number;
  status: LessonStatus;
  contentMd: string;
  exercises: Exercise[];
};

export type SubmitResult = {
  status: "passed" | "failed";
  passed: boolean;
  feedback: string;
  /** Эта попытка завершила урок (все задания урока решены). */
  lessonCompleted: boolean;
  /** До B7 — всегда 0. */
  xpAwarded: number;
  /** До B7 — всегда []. */
  newAchievements: unknown[];
};

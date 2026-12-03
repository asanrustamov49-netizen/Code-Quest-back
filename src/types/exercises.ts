import type { AchievementInfo } from "./gamification";

import type { LessonStatus } from "./courses";

export type ExerciseType = "choice" | "concept" | "fill_blank" | "predict_output" | "code" | "fix_bug";

/** Открытый тест для кода (скрытые клиенту не передаются). */
export type PublicTestCase = { name: string; call: string; expected: unknown };

/** Задание для клиента: без `answer`, подсказок и скрытых тестов. */
export type Exercise = {
  id: number;
  /** `null` — задача Code Arena вне уроков (B9). */
  lessonId: number | null;
  slug: string;
  type: ExerciseType;
  position: number;
  xpReward: number;
  prompt: string;
  starterCode: string | null;
  choices: string[] | null;
  tests: PublicTestCase[] | null;
};

/** Задание в составе урока (`GET /lessons/:id`): плюс отметка, решено ли оно этим пользователем. */
export type LessonExercise = Exercise & { solved: boolean };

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
  exercises: LessonExercise[];
};

export type SubmissionStatus = "passed" | "failed" | "error" | "timeout";

/** Результат теста для клиента (`code` / `fix_bug`): у скрытого — только номер и итог. */
export type PublicTestResult =
  | { name: string; passed: boolean; hidden: false; expected: unknown; actual?: unknown; error?: string }
  | { name: string; passed: boolean; hidden: true };

export type SubmitResult = {
  /** `error` / `timeout` — только для `code` / `fix_bug`. */
  status: SubmissionStatus;
  passed: boolean;
  feedback: string;
  /** Только `code` / `fix_bug`. */
  tests?: PublicTestResult[];
  /** Только `code` / `fix_bug`: вывод console.log. */
  output?: string;
  /** Эта попытка завершила урок (все задания урока решены). */
  lessonCompleted: boolean;
  /** XP за первое верное решение задания + XP урока, если попытка его завершила. */
  xpAwarded: number;
  levelUp: boolean;
  /** Достижения, полученные этой попыткой. */
  newAchievements: AchievementInfo[];
};

/** Задача Code Arena в `GET /arena` (B9). */
export type ArenaTask = Exercise & {
  solved: boolean;
  attempts: number;
  /** Можно открыть разбор: задача решена или попыток не меньше 3. */
  reviewAvailable: boolean;
};

/** Разбор задачи Arena (`GET /exercises/:id/review`): здесь открываются эталон и скрытые тесты. */
export type ExerciseReview = {
  exerciseId: number;
  solution: string | null;
  explanation: string | null;
  tests: (PublicTestCase & { hidden: boolean })[];
};

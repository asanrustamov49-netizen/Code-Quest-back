/**
 * Форматы seed-данных. Они же — договорённость о содержимом jsonb-колонок
 * (`exercises.options`, `exercises.answer`, `exercises.tests`, `projects.tests`),
 * на которую опираются проверка ответов (B4) и песочница (B6).
 */

/** Тест для кода: `call` — JS-выражение, вычисляемое после кода ученика; результат сравнивается с `expected`. */
export type TestCase = {
  name: string;
  call: string;
  expected: unknown;
  /** Скрытый тест: условие не показывается ученику до решения. */
  hidden?: boolean;
};

type ExerciseBase = {
  slug: string;
  prompt: string;
  xpReward: number;
};

/** Выбор варианта / вопрос на понимание: `answer.index` — номер верного варианта (с 0). */
type ChoiceExercise = ExerciseBase & {
  type: "choice" | "concept";
  options: { choices: string[] };
  answer: { index: number };
};

/** Пропуски `___` в `starterCode` заполняются по порядку значениями `answer.values`. */
type FillBlankExercise = ExerciseBase & {
  type: "fill_blank";
  starterCode: string;
  answer: { values: string[] };
};

/** Ученик пишет, что выведет `starterCode`; `answer.output` — строки вывода через \n. */
type PredictOutputExercise = ExerciseBase & {
  type: "predict_output";
  starterCode: string;
  answer: { output: string };
};

/** Код с нуля или исправление ошибки: проверка по `tests`; `answer.solution` — эталон (для разбора, клиенту не отдаётся). */
type CodeExercise = ExerciseBase & {
  type: "code" | "fix_bug";
  starterCode: string;
  tests: TestCase[];
  answer: { solution: string };
};

/**
 * Задача Code Arena (B9): только код, вне уроков. `answer.explanation` — разбор, который открывается
 * после решения или 3 попыток (`GET /exercises/:id/review`).
 */
export type ArenaExerciseSeed = Omit<CodeExercise, "answer"> & {
  answer: { solution: string; explanation: string };
};

export type ExerciseSeed = ChoiceExercise | FillBlankExercise | PredictOutputExercise | CodeExercise;
export type ExerciseType = ExerciseSeed["type"];

export type LessonSeed = {
  slug: string;
  title: string;
  contentMd: string;
  xpReward: number;
  exercises: ExerciseSeed[];
};

export type ModuleSeed = {
  slug: string;
  title: string;
  description: string;
  lessons: LessonSeed[];
};

export type CourseSeed = {
  slug: string;
  title: string;
  description: string;
  language: string;
  level: "beginner" | "intermediate" | "advanced";
  modules: ModuleSeed[];
};

export type AchievementSeed = {
  code: string;
  title: string;
  description: string;
  icon: string;
  criteria: { type: string; count: number };
};

export type ProjectSeed = {
  slug: string;
  title: string;
  description: string;
  level: "beginner" | "intermediate" | "advanced";
  requiredModuleSlug: string;
  checklist: string[];
  starterCode: string;
  tests: TestCase[];
  /** Эталонное решение: хранится только здесь, в БД не пишется; по нему тест проверяет, что проект решаем. */
  solution: string;
  xpReward: number;
};

/**
 * Перевод контента на один язык (ky / en) — пишется в колонку `translations` (миграция 011).
 * Только текст для ученика: код, ответы, `tests[].call` и `expected` не переводятся.
 * Списки (`choices`, `tests`, `checklist`, `hints`) — той же длины и в том же порядке, что русские:
 * на номерах держатся `answer.index`, отметки чек-листа и сопоставление имён тестов.
 */
export type ContentTranslation = {
  courses: Record<string, { title: string; description: string }>;
  modules: Record<string, { title: string; description: string }>;
  lessons: Record<string, { title: string; contentMd: string }>;
  /** Задания курса и задачи Arena. `tests` — имена всех тестов (и скрытых) по порядку. */
  exercises: Record<string, { prompt: string; choices?: string[]; tests?: string[]; explanation?: string }>;
  /** Подсказки без AI (seeds/hints.ts) по slug задания — три уровня. */
  hints: Record<string, [string, string, string]>;
  achievements: Record<string, { title: string; description: string }>;
  projects: Record<string, { title: string; description: string; checklist: string[]; tests: string[] }>;
};

export type TranslatedLocale = "ky" | "en";

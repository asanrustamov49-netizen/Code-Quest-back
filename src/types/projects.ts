import type { PublicTestCase, PublicTestResult, SubmissionStatus } from "./exercises";
import type { Reward } from "./gamification";

export type ProjectStatus = "locked" | "available" | "in_progress" | "completed";

export type Project = {
  id: number;
  slug: string;
  title: string;
  description: string;
  level: "beginner" | "intermediate" | "advanced";
  xpReward: number;
  position: number;
  /** Модуль, после прохождения которого открывается проект; `null` — открыт сразу. */
  requiredModule: { id: number; title: string } | null;
  status: ProjectStatus;
  /** ISO-время первой успешной сдачи или `null`. */
  completedAt: string | null;
};

export type ProjectDetail = Project & {
  checklist: { text: string; done: boolean }[];
  starterCode: string;
  tests: PublicTestCase[];
  /** Последний сданный код (после завершения — последней успешной сдачи) или `null`. */
  submittedCode: string | null;
};

export type ProjectCompleteResult = Reward & {
  status: SubmissionStatus;
  passed: boolean;
  feedback: string;
  tests: PublicTestResult[];
  output: string;
  /** Эта сдача впервые завершила проект. */
  projectCompleted: boolean;
};

import type { HintLevel } from "../services/mentor.prompts";

/** `ai` — ответ модели, `fallback` — заранее написанная подсказка (AI не настроен или не ответил). */
export type MentorSource = "ai" | "fallback";

export type HintResult = {
  hint: string;
  level: HintLevel;
  source: MentorSource;
  disclaimer: string;
};

export type ExplainResult = {
  explanation: string;
  source: "ai";
  disclaimer: string;
};

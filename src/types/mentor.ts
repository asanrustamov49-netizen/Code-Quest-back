import type { HintLevel } from "../services/mentor.prompts";

/**
 * `ai` — ответ модели; `fallback` — офлайн-режим (AI не настроен или не ответил): заранее написанные
 * подсказки, разбор частых ошибок, теория урока.
 */
export type MentorSource = "ai" | "fallback";

export type HintResult = {
  hint: string;
  level: HintLevel;
  source: MentorSource;
  disclaimer: string;
};

export type ExplainResult = {
  explanation: string;
  source: MentorSource;
  disclaimer: string;
};

export type ChatResult = {
  reply: string;
  source: MentorSource;
  disclaimer: string;
};

import "server-only";
import { anthropic } from "@ai-sdk/anthropic";
import type { LanguageModelUsage } from "ai";

/** The one place the models are chosen. Reads ANTHROPIC_API_KEY. */
export const GENERATION_MODEL_ID = "claude-sonnet-5-5";

export const generationModel = () => anthropic(GENERATION_MODEL_ID);

/** The AI review layer's model (SPEC §4.3). */
export const REVIEW_MODEL_ID = "claude-sonnet-5-5";

export const reviewModel = () => anthropic(REVIEW_MODEL_ID);

/** The eval judge (SPEC §7 Day 3 item 2): cheaper than generation and review. Evals only. */
export const JUDGE_MODEL_ID = "claude-haiku-5-5";

export const judgeModel = () => anthropic(JUDGE_MODEL_ID);

export const isModelConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY);

/** Token counts for one model call, for cost reporting (evals). */
export type ModelUsage = { model: string; inputTokens: number; outputTokens: number };

export function toModelUsage(model: string, usage: LanguageModelUsage | undefined): ModelUsage {
  return { model, inputTokens: usage?.inputTokens ?? 0, outputTokens: usage?.outputTokens ?? 0 };
}

/**
 * A log-safe summary of a model error: name, HTTP status and message only.
 * Never log the raw error, which can carry request bodies and headers.
 */
export function describeModelError(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown error";
  const status = (error as { statusCode?: unknown }).statusCode;
  return [error.name, typeof status === "number" ? `HTTP ${status}` : null, error.message].filter(Boolean).join(": ");
}

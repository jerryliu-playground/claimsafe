import "server-only";
import { generateText, Output } from "ai";
import type { ClaimsLibrary, Draft, Finding } from "../schema";
import { REVIEW_MODEL_ID, describeModelError, isModelConfigured, reviewModel, toModelUsage, type ModelUsage } from "../generate/model";
import { AiReviewOutputSchema, aiReviewUnavailable, buildReviewPrompt, toAiFindings } from "./review-core";

const REVIEW_TIMEOUT_MS = 30_000;

/**
 * AI review layer: a second model call that flags implied claims as `warn`.
 * Never throws and never returns a pass: on any failure it returns one
 * AI_REVIEW_UNAVAILABLE warning for a human to resolve.
 */
export type ReviewOptions = {
  /** Called with the review call's token usage (evals cost reporting). */
  onUsage?: (usage: ModelUsage) => void;
  /** Retries on API errors; the AI SDK default (2) when omitted. */
  maxRetries?: number;
};

export async function reviewDraft(draft: Draft, library: ClaimsLibrary, options: ReviewOptions = {}): Promise<Finding[]> {
  if (!isModelConfigured()) return [aiReviewUnavailable("the model is not configured on this server")];

  const { system, prompt } = buildReviewPrompt(draft, library);
  try {
    const { output, totalUsage } = await generateText({
      model: reviewModel(),
      system,
      prompt,
      output: Output.object({ schema: AiReviewOutputSchema }),
      maxOutputTokens: 2000,
      abortSignal: AbortSignal.timeout(REVIEW_TIMEOUT_MS),
      maxRetries: options.maxRetries,
    });
    options.onUsage?.(toModelUsage(REVIEW_MODEL_ID, totalUsage));
    return toAiFindings(output, draft);
  } catch (error) {
    console.error(`[review] ${describeModelError(error)}`);
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return [aiReviewUnavailable(timedOut ? "it timed out" : "the model call failed")];
  }
}

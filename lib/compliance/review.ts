import "server-only";
import { generateText, Output } from "ai";
import type { ClaimsLibrary, Draft, Finding } from "../schema";
import { describeModelError, isModelConfigured, reviewModel } from "../generate/model";
import { AiReviewOutputSchema, aiReviewUnavailable, buildReviewPrompt, toAiFindings } from "./review-core";

const REVIEW_TIMEOUT_MS = 30_000;

/**
 * AI review layer: a second model call that flags implied claims as `warn`.
 * Never throws and never returns a pass: on any failure it returns one
 * AI_REVIEW_UNAVAILABLE warning for a human to resolve.
 */
export async function reviewDraft(draft: Draft, library: ClaimsLibrary): Promise<Finding[]> {
  if (!isModelConfigured()) return [aiReviewUnavailable("the model is not configured on this server")];

  const { system, prompt } = buildReviewPrompt(draft, library);
  try {
    const { output } = await generateText({
      model: reviewModel(),
      system,
      prompt,
      output: Output.object({ schema: AiReviewOutputSchema }),
      maxOutputTokens: 2000,
      abortSignal: AbortSignal.timeout(REVIEW_TIMEOUT_MS),
    });
    return toAiFindings(output, draft);
  } catch (error) {
    console.error(`[review] ${describeModelError(error)}`);
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return [aiReviewUnavailable(timedOut ? "it timed out" : "the model call failed")];
  }
}

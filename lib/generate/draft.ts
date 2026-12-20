import "server-only";
import { Output, streamText } from "ai";
import { getClaimsLibrary } from "../compliance/library";
import { DraftSchema, type Brief } from "../schema";
import { describeModelError, generationModel } from "./model";
import { buildGenerationPrompt } from "./prompt";

/**
 * Streams a structured draft for a validated brief. Partial objects are for
 * display only: callers must parse the final object with DraftSchema before
 * checking or publishing it.
 */
export function streamDraft(brief: Brief, options: { abortSignal?: AbortSignal } = {}) {
  const { system, prompt } = buildGenerationPrompt(brief, getClaimsLibrary());
  return streamText({
    model: generationModel(),
    system,
    prompt,
    output: Output.object({ schema: DraftSchema }),
    maxOutputTokens: 4000,
    abortSignal: options.abortSignal,
    onError: ({ error }) => console.error(`[generate] ${describeModelError(error)}`),
  });
}

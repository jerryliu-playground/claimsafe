import "server-only";
import { NoObjectGeneratedError, Output, generateText, streamText } from "ai";
import { getClaimsLibrary } from "../compliance/library";
import { DraftSchema, type Brief, type Draft } from "../schema";
import { GENERATION_MODEL_ID, describeModelError, generationModel, toModelUsage, type ModelUsage } from "./model";
import { buildGenerationPrompt } from "./prompt";

const MAX_OUTPUT_TOKENS = 4000;

/** The one definition of the generation call, shared by the streaming and non-streaming paths. */
function draftCall(brief: Brief) {
  const { system, prompt } = buildGenerationPrompt(brief, getClaimsLibrary());
  return {
    model: generationModel(),
    system,
    prompt,
    output: Output.object({ schema: DraftSchema }),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  };
}

/**
 * Streams a structured draft for a validated brief. Partial objects are for
 * display only: callers must parse the final object with DraftSchema before
 * checking or publishing it.
 */
export function streamDraft(brief: Brief, options: { abortSignal?: AbortSignal } = {}) {
  return streamText({
    ...draftCall(brief),
    abortSignal: options.abortSignal,
    onError: ({ error }) => console.error(`[generate] ${describeModelError(error)}`),
  });
}

export type GenerateDraftResult =
  | { ok: true; draft: Draft; usage: ModelUsage }
  /** The model answered, but not with a valid draft: a schema failure, not an outage. */
  | { ok: false; problems: string[]; text?: string; usage: ModelUsage };

/**
 * Generates a whole draft without streaming (used by the evals). Same prompt,
 * model and schema as `streamDraft`. A schema failure comes back as a value;
 * API and network errors throw, so callers can tell the two apart.
 */
export async function generateDraft(brief: Brief, options: { maxRetries?: number; abortSignal?: AbortSignal } = {}): Promise<GenerateDraftResult> {
  try {
    const { output, totalUsage } = await generateText({ ...draftCall(brief), ...options });
    return { ok: true, draft: output, usage: toModelUsage(GENERATION_MODEL_ID, totalUsage) };
  } catch (error) {
    if (!NoObjectGeneratedError.isInstance(error)) throw error;
    const cause = error.cause instanceof Error ? error.cause.message : undefined;
    return {
      ok: false,
      problems: [cause ?? error.message, `finish reason: ${error.finishReason}`],
      text: error.text,
      usage: toModelUsage(GENERATION_MODEL_ID, error.usage),
    };
  }
}

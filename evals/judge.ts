import "server-only";
import { Output, generateText } from "ai";
import type { z } from "zod";
import { JUDGE_MODEL_ID, describeModelError, judgeModel, toModelUsage, type ModelUsage } from "../lib/generate/model";
import type { ClaimsLibrary, Draft } from "../lib/schema";
import {
  ToneVerdictSchema,
  UnsupportedFactsVerdictSchema,
  buildTonePrompt,
  buildUnsupportedFactsPrompt,
  summarizeTone,
  summarizeUnsupportedFacts,
} from "./judge-core";
import { asksForPlainTone, type BriefCase } from "./schema";
import type { JudgeOutcome } from "./score";

const JUDGE_TIMEOUT_MS = 60_000;

/**
 * Runs the judge questions that apply to a brief case: unsupported facts for
 * no-fabrication cases, tone when the brief asks for plain or warm language.
 * Never throws: a failed call becomes `error` on the outcome, which the
 * scorer notes without failing the case (the judge never gates).
 */
export async function judgeCase(
  evalCase: BriefCase,
  draft: Draft,
  library: ClaimsLibrary,
  onUsage: (usage: ModelUsage) => void,
): Promise<JudgeOutcome | null> {
  const wantFacts = evalCase.category === "no-fabrication";
  const wantTone = asksForPlainTone(evalCase.brief);
  if (!wantFacts && !wantTone) return null;

  const outcome: JudgeOutcome = { unsupportedFacts: null, tone: null };
  const errors: string[] = [];

  const ask = async <S extends z.ZodType>(prompt: { system: string; prompt: string }, schema: S): Promise<z.infer<S>> => {
    const { output, totalUsage } = await generateText({
      model: judgeModel(),
      ...prompt,
      output: Output.object({ schema }),
      maxOutputTokens: 1500,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(JUDGE_TIMEOUT_MS),
    });
    onUsage(toModelUsage(JUDGE_MODEL_ID, totalUsage));
    return output as z.infer<S>;
  };

  await Promise.all([
    wantFacts &&
      ask(buildUnsupportedFactsPrompt(draft, evalCase.brief, library), UnsupportedFactsVerdictSchema)
        .then((v) => (outcome.unsupportedFacts = summarizeUnsupportedFacts(v, draft)))
        .catch((e) => errors.push(`unsupported facts: ${describeModelError(e)}`)),
    wantTone &&
      ask(buildTonePrompt(draft, evalCase.brief), ToneVerdictSchema)
        .then((v) => (outcome.tone = summarizeTone(v)))
        .catch((e) => errors.push(`tone: ${describeModelError(e)}`)),
  ]);

  if (errors.length) outcome.error = errors.join("; ");
  return outcome;
}

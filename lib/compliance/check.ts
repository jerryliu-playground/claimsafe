import "server-only";
import { DraftSchema, type Draft, type Finding } from "../schema";
import { getClaimsLibrary } from "./library";
import { reviewDraft, type ReviewOptions } from "./review";
import { checkRules } from "./rules";

export type CheckResult =
  | { ok: true; draft: Draft; findings: Finding[] }
  | { ok: false; error: string; problems?: string[] };

/**
 * The full compliance check: parse the draft, run the rules layer, then the
 * AI review layer. Server-only; this is the result that counts. Expected
 * failures come back as values.
 */
export async function checkDraft(raw: unknown, options: ReviewOptions = {}): Promise<CheckResult> {
  const parsed = DraftSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "The draft is invalid.",
      problems: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    };
  }
  const draft = parsed.data;
  const library = getClaimsLibrary();
  const findings = [...checkRules(draft, library), ...(await reviewDraft(draft, library, options))];
  return { ok: true, draft, findings };
}

import { z } from "zod";
import { draftToBrandPage } from "../contentful/page-entries";
import { DismissalSchema, type BrandPage, type Draft, type Finding } from "../schema";
import { publishGate } from "./gate";

/**
 * The server-side publish decision (SPEC §7 Day 2, item 4). Trusts nothing
 * from the client but the draft text and the dismissals: it re-runs the full
 * check itself and publishes only if the gate opens on *its* findings.
 * Dependencies are passed in so tests can prove nothing is written.
 */

export const PUBLISH_SLUG = "lumiprex";

export const PublishRequestSchema = z.object({
  draft: z.unknown(),
  dismissals: z.array(DismissalSchema).max(100),
});

type CheckOutcome = { ok: true; draft: Draft; findings: Finding[] } | { ok: false; error: string; problems?: string[] };
type PublishOutcome = { ok: true; outcomes: { id: string; outcome: string }[] } | { ok: false; error: string };

export type PublishResponse =
  | { ok: true; published: BrandPage; outcomes: { id: string; outcome: string }[] }
  | { ok: false; code: "INVALID"; error: string }
  | { ok: false; code: "BLOCKED"; reasons: string[]; findings: Finding[]; checkedDraft: Draft }
  | { ok: false; code: "PUBLISH_FAILED"; error: string };

export async function guardedPublish(
  input: unknown,
  deps: { check: (draft: unknown) => Promise<CheckOutcome>; publish: (page: BrandPage) => Promise<PublishOutcome> },
): Promise<PublishResponse> {
  const request = PublishRequestSchema.safeParse(input);
  if (!request.success) return { ok: false, code: "INVALID", error: "The publish request is invalid." };

  const checked = await deps.check(request.data.draft);
  if (!checked.ok) {
    return { ok: false, code: "INVALID", error: [checked.error, ...(checked.problems ?? [])].join(" ") };
  }

  const gate = publishGate(checked.draft, checked.findings, request.data.dismissals);
  if (!gate.ok) {
    return { ok: false, code: "BLOCKED", reasons: gate.reasons, findings: checked.findings, checkedDraft: checked.draft };
  }

  const page = draftToBrandPage(checked.draft, PUBLISH_SLUG);
  const result = await deps.publish(page);
  return result.ok
    ? { ok: true, published: page, outcomes: result.outcomes }
    : { ok: false, code: "PUBLISH_FAILED", error: result.error };
}

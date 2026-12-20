import type { Draft } from "../schema";

export type SentenceChange =
  | { kind: "changed"; id: string; before: string; after: string; claimBefore: string | null; claimAfter: string | null }
  | { kind: "removed"; id: string; before: string }
  | { kind: "added"; id: string; after: string };

export type DraftDiff = {
  sentences: SentenceChange[];
  safetyInfo: { before: string | null; after: string | null } | null;
};

const sentencesById = (draft: Draft) =>
  new Map(draft.sections.flatMap((s) => s.sentences).map((s) => [s.id, s] as const));

/** Differences between the AI draft and the current copy, by sentence id (ids are stable). */
export function diffDrafts(before: Draft, after: Draft): DraftDiff {
  const a = sentencesById(before);
  const b = sentencesById(after);
  const sentences: SentenceChange[] = [];
  for (const [id, s] of a) {
    const next = b.get(id);
    if (!next) sentences.push({ kind: "removed", id, before: s.text });
    else if (next.text !== s.text || next.claimId !== s.claimId)
      sentences.push({ kind: "changed", id, before: s.text, after: next.text, claimBefore: s.claimId, claimAfter: next.claimId });
  }
  for (const [id, s] of b) if (!a.has(id)) sentences.push({ kind: "added", id, after: s.text });
  const safetyInfo = before.safetyInfo === after.safetyInfo ? null : { before: before.safetyInfo, after: after.safetyInfo };
  return { sentences, safetyInfo };
}

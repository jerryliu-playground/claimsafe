import { DraftSentenceSchema, type ClaimsLibrary, type Draft, type DraftSentence } from "../schema";

/** Pure draft edits for the approval step. Each returns a new draft or an error message. */

export type EditResult = { ok: true; draft: Draft } | { ok: false; error: string };

export function findSentence(draft: Draft, id: string): DraftSentence | undefined {
  for (const section of draft.sections) {
    const sentence = section.sentences.find((s) => s.id === id);
    if (sentence) return sentence;
  }
  return undefined;
}

/** Replaces a sentence's text and claim tag, validated with DraftSentenceSchema. */
export function updateSentence(draft: Draft, id: string, change: { text: string; claimId: string | null }): EditResult {
  if (!findSentence(draft, id)) return { ok: false, error: `Sentence ${id} not found.` };
  const parsed = DraftSentenceSchema.safeParse({ id, ...change });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid sentence." };
  return {
    ok: true,
    draft: {
      ...draft,
      sections: draft.sections.map((section) => ({
        ...section,
        sentences: section.sentences.map((s) => (s.id === id ? parsed.data : s)),
      })),
    },
  };
}

/** Replaces the sentence with its tagged claim's approved wording ("accept"). */
export function applyApprovedWording(draft: Draft, id: string, library: Pick<ClaimsLibrary, "claims">): EditResult {
  const sentence = findSentence(draft, id);
  if (!sentence) return { ok: false, error: `Sentence ${id} not found.` };
  const claim = library.claims.find((c) => c.claimId === sentence.claimId);
  if (!claim) return { ok: false, error: `Sentence ${id} has no approved claim to copy.` };
  return updateSentence(draft, id, { text: claim.text, claimId: claim.claimId });
}

/** Deletes a sentence; an emptied section is removed. The last sentence cannot be deleted. */
export function deleteSentence(draft: Draft, id: string): EditResult {
  if (!findSentence(draft, id)) return { ok: false, error: `Sentence ${id} not found.` };
  const sections = draft.sections
    .map((section) => ({ ...section, sentences: section.sentences.filter((s) => s.id !== id) }))
    .filter((section) => section.sentences.length > 0);
  if (sections.length === 0) return { ok: false, error: "The page needs at least one sentence." };
  return { ok: true, draft: { ...draft, sections } };
}

/** Sets the safety information to the approved template (the only way to set it in the MVP). */
export function insertSafetyInfo(draft: Draft, library: Pick<ClaimsLibrary, "safetyInfoTemplate">): Draft {
  return { ...draft, safetyInfo: library.safetyInfoTemplate };
}

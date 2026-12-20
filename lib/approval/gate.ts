import type { Dismissal, Draft, Finding } from "../schema";

/**
 * Publish gating (SPEC §7 Day 2, item 4). Pure: the editor uses it to
 * disable the button, and the publish Server Action uses it on findings it
 * computed itself.
 */

/** What a page-level dismissal is tied to: title, headings and safety info. */
export function pageFingerprint(draft: Draft): string {
  return JSON.stringify({
    title: draft.title,
    headings: draft.sections.map((s) => s.heading),
    safetyInfo: draft.safetyInfo,
  });
}

/** The exact text a dismissal for `target` must match; null if the sentence no longer exists. */
export function targetText(draft: Draft, target: string): string | null {
  if (target === "page") return pageFingerprint(draft);
  for (const section of draft.sections) {
    const sentence = section.sentences.find((s) => s.id === target);
    if (sentence) return sentence.text;
  }
  return null;
}

/** True if the dismissal still applies: its target exists with the same text. */
export function isDismissalCurrent(draft: Draft, dismissal: Dismissal): boolean {
  return targetText(draft, dismissal.target) === dismissal.text;
}

export type PublishGate = { ok: true } | { ok: false; reasons: string[] };

const label = (target: string) => (target === "page" ? "the page" : target);

/**
 * Publishing is allowed only when no finding is `block` and every `warn` has
 * a current dismissal for its target. A dismissal never clears a block.
 */
export function publishGate(draft: Draft, findings: readonly Finding[], dismissals: readonly Dismissal[]): PublishGate {
  const dismissed = new Set(dismissals.filter((d) => isDismissalCurrent(draft, d)).map((d) => d.target));
  const blocked = [...new Set(findings.filter((f) => f.level === "block").map((f) => f.target))];
  const openWarns = [
    ...new Set(findings.filter((f) => f.level === "warn" && !dismissed.has(f.target)).map((f) => f.target)),
  ].filter((t) => !blocked.includes(t));

  const reasons = [
    ...blocked.map((t) => `Fix the block on ${label(t)}, then re-check.`),
    ...openWarns.map((t) => `Resolve the warning on ${label(t)}: edit the copy or keep it with a note.`),
  ];
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}

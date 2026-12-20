import { describe, expect, it } from "vitest";
import claimsJson from "@/seed/approved-claims.json";
import sampleDraft from "@/seed/draft-lumiprex-step3.json";
import { checkRules } from "@/lib/compliance/rules";
import { ClaimsLibrarySchema, DismissalSchema, DraftSchema, type Dismissal, type Draft, type Finding } from "@/lib/schema";
import { diffDrafts } from "./diff";
import { applyApprovedWording, deleteSentence, findSentence, insertSafetyInfo, updateSentence } from "./edits";
import { isDismissalCurrent, pageFingerprint, publishGate, targetText } from "./gate";

const library = ClaimsLibrarySchema.parse(claimsJson);
const step3 = DraftSchema.parse(sampleDraft);
const ok = (r: { ok: true; draft: Draft } | { ok: false; error: string }) => {
  if (!r.ok) throw new Error(r.error);
  return r.draft;
};
const aiWarn = (target: string): Finding => ({ target, level: "warn", layer: "ai", codes: ["IMPLIED_CLAIM"], reason: "r" });
const S6_REWRITE = "Talk to your doctor about whether Lumiprex is right for you.";

/** SPEC §6 Step 5 through the edit functions, as the UI applies it. */
function step5(): Draft {
  let d = ok(applyApprovedWording(step3, "s3", library));
  d = ok(deleteSentence(d, "s4"));
  d = ok(updateSentence(d, "s6", { text: S6_REWRITE, claimId: null }));
  return insertSafetyInfo(d, library);
}

describe("edits", () => {
  it("applies SPEC §6 Step 5 and the rules then pass everything", () => {
    const d = step5();
    expect(findSentence(d, "s3")?.text).toBe(library.claims[2].text);
    expect(findSentence(d, "s4")).toBeUndefined();
    expect(d.safetyInfo).toBe(library.safetyInfoTemplate);
    expect(checkRules(d, library).every((f) => f.level === "pass")).toBe(true);
    expect(DraftSchema.safeParse(d).success).toBe(true);
  });

  it("does not mutate the input draft", () => {
    const before = structuredClone(step3);
    step5();
    expect(step3).toEqual(before);
  });

  it("rejects an edit that is two sentences or blank", () => {
    expect(updateSentence(step3, "s1", { text: "One. Two.", claimId: null })).toEqual({ ok: false, error: "text must be a single sentence" });
    expect(updateSentence(step3, "s1", { text: "  ", claimId: null }).ok).toBe(false);
  });

  it("can retag a sentence and trims its text", () => {
    const d = ok(updateSentence(step3, "s6", { text: "  One injection a month.  ", claimId: "C2" }));
    expect(findSentence(d, "s6")).toEqual({ id: "s6", text: "One injection a month.", claimId: "C2" });
  });

  it("cannot use approved wording for an untagged or unknown sentence", () => {
    expect(applyApprovedWording(step3, "s4", library).ok).toBe(false);
    expect(applyApprovedWording(step3, "s99", library).ok).toBe(false);
  });

  it("removes a section when its last sentence is deleted, but keeps at least one sentence", () => {
    const d = ok(deleteSentence(ok(deleteSentence(step3, "s5")), "s6"));
    expect(d.sections).toHaveLength(1);
    const single: Draft = { title: "T", sections: [{ heading: "H", sentences: [{ id: "s1", text: "Hi.", claimId: null }] }], safetyInfo: null };
    expect(deleteSentence(single, "s1")).toEqual({ ok: false, error: "The page needs at least one sentence." });
  });
});

describe("publishGate", () => {
  it("blocks the Step 3 draft and names every block and open warning", () => {
    const findings = [...checkRules(step3, library), aiWarn("s6")];
    const gate = publishGate(step3, findings, []);
    expect(gate).toEqual({
      ok: false,
      reasons: [
        "Fix the block on s3, then re-check.",
        "Fix the block on s4, then re-check.",
        "Fix the block on the page, then re-check.",
        "Resolve the warning on s6: edit the copy or keep it with a note.",
      ],
    });
  });

  it("a dismissal never clears a block", () => {
    const findings = checkRules(step3, library);
    const dismissals: Dismissal[] = [{ target: "s4", text: targetText(step3, "s4")!, note: "Fine" }];
    expect(publishGate(step3, findings, dismissals).ok).toBe(false);
  });

  it("opens for Step 5 once the AI's page warning is dismissed with a note", () => {
    const d = step5();
    const findings = [...checkRules(d, library), aiWarn("page")];
    expect(publishGate(d, findings, [])).toEqual({
      ok: false,
      reasons: ["Resolve the warning on the page: edit the copy or keep it with a note."],
    });
    const dismissal = { target: "page", text: pageFingerprint(d), note: "Title is brand positioning, approved by MLR." };
    expect(publishGate(d, findings, [dismissal])).toEqual({ ok: true });
  });

  it("covers any later AI warning on the same unchanged text", () => {
    const d = step5();
    const dismissal = { target: "s2", text: targetText(d, "s2")!, note: "Placebo figure is in the claim library." };
    expect(publishGate(d, [aiWarn("s2"), { ...aiWarn("s2"), reason: "different wording" }], [dismissal])).toEqual({ ok: true });
  });

  it("voids a dismissal when its sentence is edited", () => {
    const dismissal = { target: "s6", text: targetText(step3, "s6")!, note: "Keep" };
    expect(isDismissalCurrent(step3, dismissal)).toBe(true);
    const edited = ok(updateSentence(step3, "s6", { text: "Never miss another day of school.", claimId: null }));
    expect(isDismissalCurrent(edited, dismissal)).toBe(false);
    expect(publishGate(edited, [aiWarn("s6")], [dismissal]).ok).toBe(false);
  });

  it("voids a page dismissal when safety info is inserted", () => {
    const dismissal = { target: "page", text: pageFingerprint(step3), note: "Keep" };
    expect(isDismissalCurrent(insertSafetyInfo(step3, library), dismissal)).toBe(false);
  });

  it("ignores a dismissal for a deleted sentence", () => {
    const d = ok(deleteSentence(step3, "s6"));
    expect(isDismissalCurrent(d, { target: "s6", text: targetText(step3, "s6")!, note: "Keep" })).toBe(false);
  });
});

describe("DismissalSchema", () => {
  it("requires a note", () => {
    expect(DismissalSchema.safeParse({ target: "s6", text: "x", note: "  " }).success).toBe(false);
    expect(DismissalSchema.safeParse({ target: "s6", text: "x", note: "Reviewed with MLR" }).success).toBe(true);
    expect(DismissalSchema.safeParse({ target: "title", text: "x", note: "n" }).success).toBe(false);
  });
});

describe("diffDrafts", () => {
  it("lists the Step 5 changes against the AI draft", () => {
    const diff = diffDrafts(step3, step5());
    expect(diff.sentences.map((c) => [c.kind, c.id])).toEqual([
      ["changed", "s3"],
      ["removed", "s4"],
      ["changed", "s6"],
    ]);
    expect(diff.safetyInfo).toEqual({ before: null, after: library.safetyInfoTemplate });
  });

  it("reports a retag as a change even with the same text", () => {
    const d = ok(updateSentence(step3, "s6", { text: findSentence(step3, "s6")!.text, claimId: "C2" }));
    expect(diffDrafts(step3, d).sentences).toEqual([
      expect.objectContaining({ kind: "changed", id: "s6", claimBefore: null, claimAfter: "C2" }),
    ]);
  });

  it("is empty for no changes", () => {
    expect(diffDrafts(step3, step3)).toEqual({ sentences: [], safetyInfo: null });
  });

  it("reports added sentences", () => {
    const d: Draft = { ...step3, sections: [...step3.sections, { heading: "New", sentences: [{ id: "s9", text: "Hi.", claimId: null }] }] };
    expect(diffDrafts(step3, d).sentences).toEqual([{ kind: "added", id: "s9", after: "Hi." }]);
  });
});

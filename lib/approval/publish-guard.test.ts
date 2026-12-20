import { describe, expect, it, vi } from "vitest";
import claimsJson from "@/seed/approved-claims.json";
import sampleDraft from "@/seed/draft-lumiprex-step3.json";
import { checkRules } from "@/lib/compliance/rules";
import { ClaimsLibrarySchema, DraftSchema, type BrandPage, type Draft, type Finding } from "@/lib/schema";
import { loadSeed } from "@/seed/load";
import { applyApprovedWording, deleteSentence, insertSafetyInfo, updateSentence } from "./edits";
import { pageFingerprint, targetText } from "./gate";
import { guardedPublish } from "./publish-guard";

const library = ClaimsLibrarySchema.parse(claimsJson);
const step3 = DraftSchema.parse(sampleDraft);
const ok = (r: { ok: true; draft: Draft } | { ok: false; error: string }) => {
  if (!r.ok) throw new Error(r.error);
  return r.draft;
};
function step5(): Draft {
  let d = ok(applyApprovedWording(step3, "s3", library));
  d = ok(deleteSentence(d, "s4"));
  d = ok(updateSentence(d, "s6", { text: "Talk to your doctor about whether Lumiprex is right for you.", claimId: null }));
  return insertSafetyInfo(d, library);
}

/** A server check: real rules plus scripted AI findings. */
const checkWith = (aiFindings: (d: Draft) => Finding[]) => async (raw: unknown) => {
  const parsed = DraftSchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: "The draft is invalid." };
  return { ok: true as const, draft: parsed.data, findings: [...checkRules(parsed.data, library), ...aiFindings(parsed.data)] };
};
const aiWarn = (target: string): Finding => ({ target, level: "warn", layer: "ai", codes: ["IMPLIED_CLAIM"], reason: "r" });
const fakePublish = () =>
  vi.fn<(page: BrandPage) => Promise<{ ok: true; outcomes: { id: string; outcome: string }[] }>>(async () => ({
    ok: true,
    outcomes: [{ id: "page-lumiprex", outcome: "updated" }],
  }));

describe("guardedPublish", () => {
  it("writes nothing for the SPEC §6 Step 3 draft", async () => {
    const publish = fakePublish();
    const result = await guardedPublish({ draft: step3, dismissals: [] }, { check: checkWith(() => [aiWarn("s6")]), publish });
    expect(publish).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, code: "BLOCKED" });
    if (!result.ok && result.code === "BLOCKED") {
      expect(result.reasons).toContain("Fix the block on s4, then re-check.");
      expect(result.findings.some((f) => f.level === "block")).toBe(true);
    }
  });

  it("ignores client dismissals of blocks", async () => {
    const publish = fakePublish();
    const dismissals = ["s3", "s4"].map((t) => ({ target: t, text: targetText(step3, t)!, note: "Trust me" }));
    dismissals.push({ target: "page", text: pageFingerprint(step3), note: "Trust me" });
    const result = await guardedPublish({ draft: step3, dismissals }, { check: checkWith(() => []), publish });
    expect(publish).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, code: "BLOCKED" });
  });

  it("refuses a new AI warning the human has not seen yet", async () => {
    const publish = fakePublish();
    const d = step5();
    const dismissals = [{ target: "page", text: pageFingerprint(d), note: "Title is positioning." }];
    const result = await guardedPublish({ draft: d, dismissals }, { check: checkWith(() => [aiWarn("page"), aiWarn("s2")]), publish });
    expect(publish).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, code: "BLOCKED", reasons: ["Resolve the warning on s2: edit the copy or keep it with a note."] });
  });

  it("publishes the Step 5 copy, as the seed brand page, once every warning is dismissed", async () => {
    const publish = fakePublish();
    const d = step5();
    const dismissals = [{ target: "page", text: pageFingerprint(d), note: "Title is positioning." }];
    const result = await guardedPublish({ draft: d, dismissals }, { check: checkWith(() => [aiWarn("page")]), publish });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls[0][0]).toEqual(loadSeed().brandPage);
    expect(result).toMatchObject({ ok: true });
  });

  it("publishes what the server checked, not a client-side findings list", async () => {
    const publish = fakePublish();
    // The client claims everything passed; the server's own check still blocks.
    const result = await guardedPublish(
      { draft: step3, dismissals: [], findings: [{ target: "page", level: "pass" }] },
      { check: checkWith(() => []), publish },
    );
    expect(publish).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, code: "BLOCKED" });
  });

  it.each([
    ["a missing draft", { dismissals: [] }, "INVALID"],
    ["a malformed draft", { draft: { title: "x" }, dismissals: [] }, "INVALID"],
    ["a dismissal without a note", { draft: step3, dismissals: [{ target: "s6", text: "x", note: "" }] }, "INVALID"],
  ])("rejects %s without publishing", async (_, input, code) => {
    const publish = fakePublish();
    const result = await guardedPublish(input, { check: checkWith(() => []), publish });
    expect(publish).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, code });
  });

  it("reports a Contentful failure", async () => {
    const d = step5();
    const dismissals = [{ target: "page", text: pageFingerprint(d), note: "ok" }];
    const result = await guardedPublish(
      { draft: d, dismissals },
      { check: checkWith(() => [aiWarn("page")]), publish: async () => ({ ok: false, error: "HTTP 422" }) },
    );
    expect(result).toEqual({ ok: false, code: "PUBLISH_FAILED", error: "HTTP 422" });
  });
});

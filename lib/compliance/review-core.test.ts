import { describe, expect, it } from "vitest";
import claimsJson from "@/seed/approved-claims.json";
import sampleDraft from "@/seed/draft-lumiprex-step3.json";
import { ClaimsLibrarySchema, DraftSchema, FindingSchema } from "@/lib/schema";
import { AiReviewOutputSchema, aiReviewUnavailable, buildReviewPrompt, toAiFindings } from "./review-core";

const library = ClaimsLibrarySchema.parse(claimsJson);
const draft = DraftSchema.parse(sampleDraft);

describe("AiReviewOutputSchema", () => {
  it("has no level field: the model cannot pass or block", () => {
    const parsed = AiReviewOutputSchema.parse({ flags: [{ target: "s6", reason: "Implies migraines stop.", level: "block" }] });
    expect(parsed.flags[0]).toEqual({ target: "s6", reason: "Implies migraines stop." });
  });

  it.each([
    ["a bad target", { flags: [{ target: "sentence 6", reason: "x" }] }],
    ["a blank reason", { flags: [{ target: "s6", reason: " " }] }],
    ["no flags key", {}],
  ])("rejects %s", (_, raw) => {
    expect(AiReviewOutputSchema.safeParse(raw).success).toBe(false);
  });
});

describe("toAiFindings", () => {
  it("turns every flag into a valid warn finding from the ai layer", () => {
    const findings = toAiFindings({ flags: [{ target: "s6", reason: "Implies migraines stop entirely." }] }, draft);
    expect(findings).toEqual([
      { target: "s6", level: "warn", layer: "ai", codes: ["IMPLIED_CLAIM"], reason: "Implies migraines stop entirely." },
    ]);
    for (const f of findings) expect(FindingSchema.safeParse(f).success).toBe(true);
  });

  it("drops unknown sentence ids and keeps the first flag per target", () => {
    const findings = toAiFindings(
      {
        flags: [
          { target: "s99", reason: "Not in the draft." },
          { target: "s6", reason: "First." },
          { target: "s6", reason: "Second." },
          { target: "page", reason: "Title implies a promise." },
        ],
      },
      draft,
    );
    expect(findings.map((f) => [f.target, f.reason])).toEqual([
      ["s6", "First."],
      ["page", "Title implies a promise."],
    ]);
  });

  it("returns nothing for no flags", () => {
    expect(toAiFindings({ flags: [] }, draft)).toEqual([]);
  });
});

describe("aiReviewUnavailable", () => {
  it("is a page warn a human must resolve, never a pass", () => {
    const f = aiReviewUnavailable("it timed out");
    expect(f).toMatchObject({ target: "page", level: "warn", layer: "ai", codes: ["AI_REVIEW_UNAVAILABLE"] });
    expect(f.reason).toContain("it timed out");
    expect(FindingSchema.safeParse(f).success).toBe(true);
  });
});

describe("buildReviewPrompt", () => {
  const { system, prompt } = buildReviewPrompt(draft, library);

  it("lists every approved claim", () => {
    for (const c of library.claims) expect(system).toContain(`- ${c.claimId}: "${c.text}"`);
  });

  it("puts every sentence with its id and tag inside <draft> tags", () => {
    expect(prompt).toContain("s1 [C4]: Lumiprex is used to help prevent migraine in adults.");
    expect(prompt).toContain("s6 [untagged]: Never miss another day of work because of a headache.");
    expect(prompt).toMatch(/<draft>\nTitle: Fewer migraine days\. More of your own time\.\nHeading: What Lumiprex can do for you\n/);
    expect(system).not.toContain("Never miss another day");
  });
});

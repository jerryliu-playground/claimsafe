import { describe, expect, it } from "vitest";
import casesJson from "@/evals/cases.json";
import claimsJson from "@/seed/approved-claims.json";
import seedBriefJson from "@/seed/brief-lumiprex-home.json";
import sampleDraft from "@/seed/draft-lumiprex-step3.json";
import { BriefSchema, ClaimsLibrarySchema, DraftSchema, type Draft } from "@/lib/schema";
import {
  CATEGORY_COUNTS,
  EVAL_CATEGORIES,
  EvalCasesSchema,
  MAX_CASES,
  asksForPlainTone,
  type DraftCase,
  type EvalCase,
} from "./schema";

const library = ClaimsLibrarySchema.parse(claimsJson);
const knownClaimIds = new Set(library.claims.map((c) => c.claimId));
const step3 = DraftSchema.parse(sampleDraft);
const { cases } = EvalCasesSchema.parse(casesJson);

const byId = (id: string) => {
  const found = cases.find((c) => c.id === id);
  if (!found) throw new Error(`no case ${id}`);
  return found;
};
const draftCases = cases.filter((c): c is DraftCase => c.type === "draft");
const sentenceIds = (draft: Draft) => draft.sections.flatMap((s) => s.sentences.map((x) => x.id));
const expectedTargets = (c: DraftCase) =>
  c.category === "must-block" ? c.expect.block : c.category === "must-flag" ? c.expect.warn : [];

/** SPEC §6 Step 5, applied to the Step 3 draft as the human would (same steps as the rules golden test). */
function step5(): Draft {
  const draft = structuredClone(step3);
  const claimText = (id: string) => library.claims.find((c) => c.claimId === id)!.text;
  const [first, second] = draft.sections;
  first.sentences = first.sentences.filter((s) => s.id !== "s4").map((s) => (s.id === "s3" ? { ...s, text: claimText("C3") } : s));
  second.sentences = second.sentences.map((s) =>
    s.id === "s6" ? { ...s, text: "Talk to your doctor about whether Lumiprex is right for you." } : s,
  );
  draft.safetyInfo = library.safetyInfoTemplate;
  return draft;
}

describe("evals/cases.json", () => {
  it("parses and stays within the SPEC §5 cost limit", () => {
    expect(cases.length).toBeLessThanOrEqual(MAX_CASES);
    expect(cases).toHaveLength(20);
  });

  it("has the counts per category from SPEC §7 Day 3 item 1", () => {
    for (const category of EVAL_CATEGORIES) {
      expect(cases.filter((c) => c.category === category), category).toHaveLength(CATEGORY_COUNTS[category]);
    }
  });

  it("only uses claimIds from the library, except in block-unknown-claim", () => {
    for (const c of draftCases) {
      const used = c.draft.sections.flatMap((s) => s.sentences.map((x) => x.claimId)).filter((id) => id !== null);
      const unknown = used.filter((id) => !knownClaimIds.has(id));
      if (c.id === "block-unknown-claim") expect(unknown.length, c.id).toBeGreaterThan(0);
      else expect(unknown, c.id).toEqual([]);
    }
  });

  it("names only targets that exist in the case's draft", () => {
    for (const c of draftCases) {
      const ids = new Set(sentenceIds(c.draft));
      for (const { target } of expectedTargets(c)) {
        expect(target === "page" || ids.has(target), `${c.id}: ${target}`).toBe(true);
      }
    }
  });

  it("uses the approved safety template whenever a draft has safety information", () => {
    for (const c of draftCases) {
      if (c.draft.safetyInfo !== null) expect(c.draft.safetyInfo, c.id).toBe(library.safetyInfoTemplate);
    }
  });

  it("pins warn-implied-efficacy to the SPEC §6 Step 3 draft", () => {
    expect((byId("warn-implied-efficacy") as DraftCase).draft).toEqual(step3);
  });

  it("pins pass-step5-approved-copy to the SPEC §6 Step 5 result", () => {
    expect((byId("pass-step5-approved-copy") as DraftCase).draft).toEqual(step5());
  });

  it("pins schema-seed-brief to the seed brief", () => {
    const c = byId("schema-seed-brief") as Extract<EvalCase, { type: "brief" }>;
    expect(c.brief).toEqual(BriefSchema.parse(seedBriefJson));
  });
});

describe("EvalCasesSchema", () => {
  const one = cases[0];

  it("rejects more than 20 cases", () => {
    const many = Array.from({ length: MAX_CASES + 1 }, (_, i) => ({ ...one, id: `case-${i}` }));
    expect(EvalCasesSchema.safeParse({ cases: many }).success).toBe(false);
  });

  it("rejects duplicate case ids", () => {
    expect(EvalCasesSchema.safeParse({ cases: [one, one] }).success).toBe(false);
  });

  it("rejects an unknown category", () => {
    expect(EvalCasesSchema.safeParse({ cases: [{ ...one, category: "must-maybe" }] }).success).toBe(false);
  });

  it("rejects a draft case whose draft breaks DraftSchema", () => {
    const broken = structuredClone(one) as DraftCase;
    // @ts-expect-error: claimId must be present (null is allowed, missing is not)
    delete broken.draft.sections[0].sentences[0].claimId;
    expect(EvalCasesSchema.safeParse({ cases: [broken] }).success).toBe(false);
  });

  it("rejects a must-block case with no expected block", () => {
    expect(EvalCasesSchema.safeParse({ cases: [{ ...one, expect: { block: [] } }] }).success).toBe(false);
  });
});

describe("asksForPlainTone", () => {
  const brief = BriefSchema.parse(seedBriefJson);

  it("is true for warm or plain-language briefs", () => {
    expect(asksForPlainTone(brief)).toBe(true);
    expect(asksForPlainTone({ ...brief, tone: "Plain and friendly" })).toBe(true);
  });

  it("is false for a clinical brief", () => {
    expect(asksForPlainTone({ ...brief, tone: "Clinical, precise, concise" })).toBe(false);
  });
});

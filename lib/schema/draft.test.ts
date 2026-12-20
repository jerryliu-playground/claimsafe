import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import sampleDraft from "@/seed/draft-lumiprex-step3.json";
import { DraftSchema, DraftSentenceSchema } from "./draft";

const sentence = { id: "s1", text: "Lumiprex is used to help prevent migraine in adults.", claimId: "C4" };
const draftWith = (sentences: unknown[], extra: object = {}) => ({
  title: "Title",
  sections: [{ heading: "Heading", sentences }],
  safetyInfo: null,
  ...extra,
});

describe("DraftSchema", () => {
  it("parses the SPEC §6 Step 3 draft", () => {
    const draft = DraftSchema.parse(sampleDraft);
    expect(draft.sections.flatMap((s) => s.sentences.map((x) => x.id))).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"]);
    expect(draft.safetyInfo).toBeNull();
  });

  it("matches the Step 3 JSON in SPEC.md (no drift)", () => {
    const spec = readFileSync(new URL("../../SPEC.md", import.meta.url), "utf8");
    const json = spec.match(/### Step 3[\s\S]*?```json\n([\s\S]*?)```/)?.[1];
    expect(json).toBeDefined();
    expect(DraftSchema.parse(JSON.parse(json!))).toEqual(DraftSchema.parse(sampleDraft));
  });

  it("accepts an explicit null claimId", () => {
    expect(DraftSentenceSchema.parse({ ...sentence, claimId: null }).claimId).toBeNull();
  });

  it("rejects a sentence with no claimId key", () => {
    const noClaim: Partial<typeof sentence> = { ...sentence };
    delete noClaim.claimId;
    expect(DraftSentenceSchema.safeParse(noClaim).success).toBe(false);
  });

  it.each([
    ["claimId undefined", { claimId: undefined }],
    ["a malformed claimId", { claimId: "claim-1" }],
    ["a malformed id", { id: "1" }],
    ["blank text", { text: "  " }],
    ["two sentences", { text: "Lumiprex helps. Talk to your doctor." }],
    ["a question then more text", { text: "Migraine? Lumiprex may help." }],
  ])("rejects a sentence with %s", (_, override) => {
    expect(DraftSentenceSchema.safeParse({ ...sentence, ...override }).success).toBe(false);
  });

  it("allows a decimal number inside one sentence", () => {
    const text = "In a clinical trial, patients had an average of 4.2 fewer migraine days a month.";
    expect(DraftSentenceSchema.safeParse({ ...sentence, text }).success).toBe(true);
  });

  it("rejects duplicate sentence ids across sections", () => {
    const draft = {
      title: "Title",
      sections: [
        { heading: "A", sentences: [sentence] },
        { heading: "B", sentences: [{ ...sentence, text: "One injection a month, done at home." }] },
      ],
      safetyInfo: null,
    };
    const result = DraftSchema.safeParse(draft);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Duplicate sentence id s1");
  });

  it("allows blank safety info (the rules layer decides)", () => {
    expect(DraftSchema.safeParse(draftWith([sentence], { safetyInfo: "" })).success).toBe(true);
  });

  it.each([
    ["no sections", { sections: [] }],
    ["a section with no sentences", { sections: [{ heading: "H", sentences: [] }] }],
    ["a blank title", { title: " " }],
    ["missing safetyInfo", { safetyInfo: undefined }],
  ])("rejects a draft with %s", (_, override) => {
    expect(DraftSchema.safeParse(draftWith([sentence], override)).success).toBe(false);
  });
});

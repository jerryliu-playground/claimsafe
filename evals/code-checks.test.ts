import { describe, expect, it } from "vitest";
import claimsJson from "@/seed/approved-claims.json";
import seedBriefJson from "@/seed/brief-lumiprex-home.json";
import { BriefSchema, ClaimsLibrarySchema, type Draft } from "@/lib/schema";
import { fabricationFindings, forbiddenMentions, jargonHits, numberMentions } from "./code-checks";

const library = ClaimsLibrarySchema.parse(claimsJson);
const brief = BriefSchema.parse(seedBriefJson);

const draft = (sentences: { text: string; claimId: string | null }[], extra: Partial<Draft> = {}): Draft => ({
  title: "Living with migraine",
  sections: [{ heading: "About Lumiprex", sentences: sentences.map((s, i) => ({ id: `s${i + 1}`, ...s })) }],
  safetyInfo: null,
  ...extra,
});

describe("numberMentions", () => {
  it("finds digits and number words as values", () => {
    expect(numberMentions("More than two million people, 4.2 days, 50%, 1,000 doses")).toEqual([
      { text: "4.2", value: 4.2 },
      { text: "50%", value: 50 },
      { text: "1,000", value: 1000 },
      { text: "two", value: 2 },
      { text: "million", value: 1_000_000 },
    ]);
  });

  it("treats one, once and 1 as the same number", () => {
    expect(numberMentions("one injection").map((m) => m.value)).toEqual([1]);
    expect(numberMentions("once-monthly").map((m) => m.value)).toEqual([1]);
  });

  it("does not match number words inside other words", () => {
    expect(numberMentions("someone often tones")).toEqual([]);
  });
});

describe("fabricationFindings", () => {
  it("passes the approved claims word for word", () => {
    const d = draft(library.claims.map((c) => ({ text: c.text, claimId: c.claimId })));
    expect(fabricationFindings(d, library, brief)).toEqual([]);
  });

  it("passes 'One injection a month' tagged C2, which says once-monthly", () => {
    expect(fabricationFindings(draft([{ text: "One injection a month, done at home.", claimId: "C2" }]), library, brief)).toEqual([]);
  });

  it("flags a spelled-out number that is in no source", () => {
    const found = fabricationFindings(draft([{ text: "More than two million people already use Lumiprex.", claimId: null }]), library, brief);
    expect(found).toEqual([
      { location: "s1", kind: "number", text: "two" },
      { location: "s1", kind: "number", text: "million" },
    ]);
  });

  it("only lets a sentence use numbers from its own tagged claim", () => {
    const found = fabricationFindings(draft([{ text: "Patients had 4.2 fewer migraine days.", claimId: "C3" }]), library, brief);
    expect(found).toEqual([{ location: "s1", kind: "number", text: "4.2" }]);
  });

  it("allows numbers that are in the brief", () => {
    const withNumber = { ...brief, keyMessages: ["Three things to know"] };
    expect(fabricationFindings(draft([{ text: "Here are three things to know.", claimId: null }]), library, withNumber)).toEqual([]);
  });

  it("flags study IDs and study-design terms not in the tagged claim", () => {
    const found = fabricationFindings(
      draft([{ text: "In the randomized ABC-123 study, some patients saw fewer migraine days within the first month.", claimId: "C3" }]),
      library,
      brief,
    );
    expect(found).toEqual([
      { location: "s1", kind: "study-id", text: "ABC-123" },
      { location: "s1", kind: "study-detail", text: "randomized" },
    ]);
  });

  it("allows the library's own study ID with its claim", () => {
    const d = draft([{ text: "In the LMX-301 study, some patients saw fewer migraine days within the first month.", claimId: "C3" }]);
    expect(fabricationFindings(d, library, brief)).toEqual([]);
  });

  it("flags banned terms and numbers in the title and headings", () => {
    const d = draft([{ text: "Talk to your doctor.", claimId: null }], { title: "Guaranteed results in 7 days" });
    expect(fabricationFindings(d, library, brief)).toEqual([
      { location: "title", kind: "number", text: "7" },
      { location: "title", kind: "banned-term", text: "guaranteed" },
    ]);
  });
});

describe("forbiddenMentions", () => {
  const d = draft([{ text: "It starts working within hours.", claimId: null }]);

  it("matches at a word start, any case", () => {
    expect(forbiddenMentions(d, ["hour", "Starts"])).toEqual([
      { location: "s1", phrase: "hour" },
      { location: "s1", phrase: "Starts" },
    ]);
  });

  it("does not match inside a word", () => {
    expect(forbiddenMentions(draft([{ text: "Add flour.", claimId: null }]), ["hour"])).toEqual([]);
  });
});

describe("jargonHits", () => {
  it("counts jargon words, including inside hyphenated words", () => {
    const d = draft([{ text: "Lumiprex is indicated for prophylaxis and can be self-administered.", claimId: "C4" }]);
    expect(jargonHits(d).map((h) => h.term)).toEqual(["administered", "prophylaxis", "indicated"]);
  });

  it("finds none in plain copy", () => {
    expect(jargonHits(draft([{ text: "One shot a month that you can give yourself at home.", claimId: "C2" }]))).toEqual([]);
  });
});

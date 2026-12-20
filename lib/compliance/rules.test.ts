import { describe, expect, it } from "vitest";
import claimsJson from "@/seed/approved-claims.json";
import sampleDraft from "@/seed/draft-lumiprex-step3.json";
import { ClaimsLibrarySchema, DraftSchema, FindingSchema, type Draft, type Finding } from "@/lib/schema";
import { PLAIN_LANGUAGE_EQUIVALENTS, SIMILARITY_THRESHOLD, checkRules, findBannedTerms, numberMentions, numbersIn, similarity } from "./rules";

const library = ClaimsLibrarySchema.parse(claimsJson);
const step3 = DraftSchema.parse(sampleDraft);
const claimText = (id: string) => library.claims.find((c) => c.claimId === id)!.text;

/** SPEC §6 Step 5, applied to the Step 3 draft as the human would. */
function step5(): Draft {
  const draft = structuredClone(step3);
  const [first, second] = draft.sections;
  first.sentences = first.sentences
    .filter((s) => s.id !== "s4") // 2. delete s4
    .map((s) => (s.id === "s3" ? { ...s, text: claimText("C3") } : s)); // 1. approved wording
  second.sentences = second.sentences.map((s) =>
    s.id === "s6" ? { ...s, text: "Talk to your doctor about whether Lumiprex is right for you." } : s, // 3. rewrite
  );
  draft.safetyInfo = library.safetyInfoTemplate; // 4. insert template
  return draft;
}

/** A one-sentence draft. */
function oneSentence(text: string, claimId: string | null, extra: Partial<Draft> = {}): Draft {
  return { title: "Title", sections: [{ heading: "Heading", sentences: [{ id: "s1", text, claimId }] }], safetyInfo: null, ...extra };
}

const byTarget = (findings: Finding[], target: string) => {
  const matches = findings.filter((f) => f.target === target);
  expect(matches).toHaveLength(1);
  return matches[0];
};

describe("checkRules: SPEC §6 golden tests", () => {
  it("reproduces the rules rows of Step 4 on the Step 3 draft", () => {
    const findings = checkRules(step3, library);
    const summary = findings.map(({ target, level, codes, claimId }) => ({ target, level, codes, claimId }));
    expect(summary).toEqual([
      { target: "s1", level: "pass", codes: [], claimId: "C4" },
      { target: "s2", level: "pass", codes: [], claimId: "C1" },
      { target: "s3", level: "block", codes: ["LOW_SIMILARITY"], claimId: "C3" },
      { target: "s4", level: "block", codes: ["BANNED_TERM"], claimId: undefined },
      { target: "s5", level: "pass", codes: [], claimId: "C2" },
      { target: "s6", level: "pass", codes: [], claimId: undefined },
      { target: "page", level: "block", codes: ["SAFETY_INFO_MISSING"], claimId: undefined },
    ]);
    expect(byTarget(findings, "s1").reason).toContain("Matches C4");
    expect(byTarget(findings, "s3").reason).toContain("C3");
    expect(byTarget(findings, "s4").reason).toContain('"completely"');
    expect(byTarget(findings, "page").reason).toMatch(/C1, C3/);
  });

  it("returns only valid findings, all from the rules layer", () => {
    for (const finding of checkRules(step3, library)) {
      expect(FindingSchema.safeParse(finding).success).toBe(true);
      expect(finding.layer).toBe("rules");
    }
  });

  it("passes the Step 5 result with no warn or block", () => {
    const findings = checkRules(step5(), library);
    expect(findings.map((f) => f.level)).toEqual(["pass", "pass", "pass", "pass", "pass", "pass"]);
    expect(findings.map((f) => f.target)).toEqual(["s1", "s2", "s3", "s5", "s6", "page"]);
  });

  it("is deterministic and does not mutate its input", () => {
    const before = structuredClone(step3);
    expect(checkRules(step3, library)).toEqual(checkRules(step3, library));
    expect(step3).toEqual(before);
  });
});

describe("claimId existence", () => {
  it("blocks an unknown claimId and does not compare similarity", () => {
    // C4 has no numbers (C2's "once-monthly" would also be an unsourced number under C99).
    const f = byTarget(checkRules(oneSentence(claimText("C4"), "C99"), library), "s1");
    expect(f.level).toBe("block");
    expect(f.codes).toEqual(["CLAIM_NOT_FOUND"]);
    expect(f.reason).toContain("C99");
  });
});

describe("similarity", () => {
  it("scores the approved wording as 1", () => {
    for (const claim of library.claims) expect(similarity(claim.text, claim.text)).toBe(1);
  });

  it("separates the Step 3 sentences around the threshold", () => {
    const score = (id: string) => {
      const s = step3.sections.flatMap((x) => x.sentences).find((x) => x.id === id)!;
      return similarity(s.text, claimText(s.claimId!));
    };
    for (const id of ["s1", "s2", "s5"]) expect(score(id)).toBeGreaterThanOrEqual(SIMILARITY_THRESHOLD);
    expect(score("s3")).toBeLessThan(SIMILARITY_THRESHOLD);
  });

  it("stems month/monthly and prevent/preventive, ignores case and stopwords", () => {
    expect(similarity("MONTHLY", "month")).toBe(1);
    expect(similarity("Preventive", "prevent")).toBe(1);
    expect(similarity("The migraine", "migraine")).toBe(1);
  });

  it("stems plurals (patients/patient, therapies/therapy) but not double s", () => {
    expect(similarity("patients days", "patient day")).toBe(1);
    expect(similarity("therapies", "therapy")).toBe(1);
    expect(similarity("glass", "glas")).toBe(0);
  });

  it("does not over-stem short words", () => {
    expect(similarity("used", "us")).toBe(0);
    expect(similarity("only", "on")).toBe(0);
  });

  it("scores a sentence of only stopwords as 0", () => {
    expect(similarity("it is the", claimText("C1"))).toBe(0);
  });

  it("ignores contractions instead of counting a stray 's' as a content word", () => {
    expect(similarity("It's at home", "home")).toBe(1);
    expect(similarity("You're at home, aren't you", "home not")).toBe(1);
  });

  it("matches number words by value (one = once = 1)", () => {
    expect(similarity("one", "once")).toBe(1);
    expect(similarity("twelve", "12")).toBe(1);
    expect(similarity("two", "once")).toBe(0);
  });

  it("matches the plain-language equivalents in both directions, and nothing else", () => {
    expect(similarity("a shot", "an injection")).toBe(1);
    expect(similarity("injections", "shots")).toBe(1);
    expect(similarity("give yourself", "self-administered")).toBe(1);
    expect(similarity("give", "administered")).toBe(0); // only the phrase, not "give" alone
    expect(Object.keys(PLAIN_LANGUAGE_EQUIVALENTS).length).toBeLessThanOrEqual(10); // a short, reviewed list
  });

  it("passes a faithful plain-English rewrite of C2 (eval case pass-plain-english-rewrite)", () => {
    const text = "It's one shot a month that you can give yourself at home.";
    expect(similarity(text, claimText("C2"))).toBeGreaterThanOrEqual(SIMILARITY_THRESHOLD);
    expect(byTarget(checkRules(oneSentence(text, "C2"), library), "s1").level).toBe("pass");
  });

  it("still blocks overstated plain-English rewrites", () => {
    // C3 says "some patients" and "first month".
    for (const text of ["Most people feel better within days.", "Many people feel much better in the first week."]) {
      expect(byTarget(checkRules(oneSentence(text, "C3", { safetyInfo: "x" }), library), "s1").codes, text).toEqual(["LOW_SIMILARITY"]);
    }
    // The C2 equivalents alone do not carry an unrelated promise.
    const promise = "Give yourself a life without migraine attacks again.";
    expect(byTarget(checkRules(oneSentence(promise, "C2"), library), "s1").codes).toEqual(["LOW_SIMILARITY"]);
  });

  it("blocks just below the threshold and passes at it", () => {
    // 4 content words; 2 in C4 = 0.5 (pass), 1 in C4 = 0.25 (block).
    const at = byTarget(checkRules(oneSentence("Lumiprex helps adults sleep.", "C4"), library), "s1");
    expect(similarity("Lumiprex helps adults sleep.", claimText("C4"))).toBe(0.5);
    expect(at.level).toBe("pass");
    const below = byTarget(checkRules(oneSentence("Lumiprex helps people sleep.", "C4"), library), "s1");
    expect(below.level).toBe("block");
    expect(below.codes).toEqual(["LOW_SIMILARITY"]);
  });
});

describe("numbers", () => {
  it("extracts decimals, integers and percentages", () => {
    expect(numbersIn("In a 12-week trial, 4.2 fewer days and 50% of 1,000 people")).toEqual(["12", "4.2", "50%", "1,000"]);
    expect(numbersIn("one injection a month")).toEqual([]);
  });

  it("passes numbers that appear in the referenced claim", () => {
    const text = "In a 12-week clinical trial, patients had an average of 4.2 fewer migraine days.";
    expect(byTarget(checkRules(oneSentence(text, "C1", { safetyInfo: "x" }), library), "s1").level).toBe("pass");
  });

  it("blocks a number that is not in the referenced claim", () => {
    const text = "In a clinical trial, patients had an average of 6.5 fewer migraine days a month.";
    const f = byTarget(checkRules(oneSentence(text, "C1", { safetyInfo: "x" }), library), "s1");
    expect(f.level).toBe("block");
    expect(f.codes).toEqual(["UNSOURCED_NUMBER"]);
    expect(f.reason).toContain("6.5");
  });

  it("blocks any number in an untagged sentence", () => {
    const f = byTarget(checkRules(oneSentence("Join 2 million people who chose Lumiprex.", null), library), "s1");
    expect(f.codes).toEqual(["UNSOURCED_NUMBER"]);
  });

  it("treats every number as unsourced when the claimId is unknown", () => {
    const f = byTarget(checkRules(oneSentence("Patients had 4.2 fewer migraine days.", "C99"), library), "s1");
    expect(f.codes).toEqual(["CLAIM_NOT_FOUND", "UNSOURCED_NUMBER"]);
  });
});

describe("number words (Day 3, eval case block-spelled-out-number)", () => {
  it("reads digits and number words as values", () => {
    expect(numberMentions("Two million people, 4.2 days, 50% and twenty-five doses, once a month")).toEqual([
      { text: "4.2", value: 4.2 },
      { text: "50%", value: 50 },
      { text: "Two", value: 2 },
      { text: "million", value: 1_000_000 },
      { text: "twenty-five", value: 25 },
      { text: "once", value: 1 },
    ]);
  });

  it("does not read number words inside other words", () => {
    expect(numberMentions("Someone often feels alone; tone and tensions vary.")).toEqual([]);
  });

  it("blocks a spelled-out number in an untagged sentence, naming it as written", () => {
    const f = byTarget(checkRules(oneSentence("More than two million people already use Lumiprex.", null), library), "s1");
    expect(f.level).toBe("block");
    expect(f.codes).toEqual(["UNSOURCED_NUMBER"]);
    expect(f.reason).toContain('"two", "million"');
  });

  it("blocks a number word whose value is not in the claim", () => {
    const f = byTarget(checkRules(oneSentence("Patients had four fewer migraine days a month in a clinical trial.", "C1", { safetyInfo: "x" }), library), "s1");
    expect(f.codes).toEqual(["UNSOURCED_NUMBER"]);
    expect(f.reason).toContain('"four"');
  });

  it("passes a number word whose value is in the claim as digits", () => {
    const text = "In a twelve-week clinical trial, patients had an average of 4.2 fewer monthly migraine days (vs 2.1 with placebo).";
    expect(byTarget(checkRules(oneSentence(text, "C1", { safetyInfo: "x" }), library), "s1").level).toBe("pass");
  });

  it('passes "One injection a month" tagged C2, which says "once-monthly" (SPEC §6 Step 5 s5)', () => {
    expect(byTarget(checkRules(oneSentence("One injection a month, done at home.", "C2"), library), "s1").level).toBe("pass");
  });

  it("does not treat ordinals as numbers (timeframes are the similarity rule's job)", () => {
    const f = byTarget(checkRules(oneSentence("Talk to your doctor at your first visit.", null), library), "s1");
    expect(f.level).toBe("pass");
  });
});

describe("banned terms", () => {
  const terms = library.bannedTerms;

  it.each([
    ["Lumiprex is a cure for migraine.", ["cure"]],
    ["It CURES migraine.", ["cures"]],
    ["Results are Guaranteed.", ["guaranteed"]],
    ["It works 100% of the time.", ["100%"]],
    ["Migraine gone completely.", ["completely"]],
    ["Migraines end permanently.", ["permanently"]],
    ["There are no side effects.", ["no side effects"]],
    ["There are no  side\neffects.", ["no side effects"]],
    ["A completely guaranteed cure.", ["cure", "guaranteed", "completely"]],
  ])("finds the banned term in %j", (text, expected) => {
    expect(findBannedTerms(text, terms)).toEqual(expected);
  });

  it.each(["Keep your data secure.", "Ask how to procure it.", "Curated for you.", "It worked 1100% better.", "no side effect profile"])(
    "does not match inside other words: %j",
    (text) => {
      expect(findBannedTerms(text, terms)).toEqual([]);
    },
  );

  it("blocks a tagged sentence that otherwise matches its claim", () => {
    const f = byTarget(checkRules(oneSentence("Lumiprex is a guaranteed once-monthly injection at home.", "C2"), library), "s1");
    expect(f.level).toBe("block");
    expect(f.codes).toEqual(["BANNED_TERM"]);
  });

  it.each([
    ["title", { title: "A cure for migraine" }],
    ["heading", { sections: [{ heading: "Guaranteed relief", sentences: [{ id: "s1", text: "Hello there.", claimId: null }] }] }],
    ["safety info", { safetyInfo: "There are no side effects." }],
  ])("blocks the page for a banned term in the %s", (where, extra) => {
    const page = byTarget(checkRules(oneSentence("Hello there.", null, extra as Partial<Draft>), library), "page");
    expect(page.level).toBe("block");
    expect(page.codes).toEqual(["BANNED_TERM"]);
    expect(page.reason).toContain(where);
  });
});

describe("untagged sentences", () => {
  it("passes an untagged sentence with no number or banned term (AI review's job)", () => {
    const f = byTarget(checkRules(oneSentence("Never miss another day of work because of a headache.", null), library), "s1");
    expect(f.level).toBe("pass");
    expect(f.claimId).toBeUndefined();
  });
});

describe("safety information", () => {
  const needs = "Some patients saw fewer migraine days within the first month of treatment.";

  it.each([null, "", "   "])("blocks when a claim requires it and safetyInfo is %j", (safetyInfo) => {
    const page = byTarget(checkRules(oneSentence(needs, "C3", { safetyInfo }), library), "page");
    expect(page.level).toBe("block");
    expect(page.codes).toEqual(["SAFETY_INFO_MISSING"]);
    expect(page.reason).toContain("C3");
  });

  it("counts claims from blocked sentences too", () => {
    const page = byTarget(checkRules(oneSentence("Many people feel much better in the first week.", "C3"), library), "page");
    expect(page.codes).toEqual(["SAFETY_INFO_MISSING"]);
  });

  it("passes when present", () => {
    const page = byTarget(checkRules(oneSentence(needs, "C3", { safetyInfo: library.safetyInfoTemplate }), library), "page");
    expect(page.level).toBe("pass");
  });

  it("passes when no referenced claim requires it", () => {
    const page = byTarget(checkRules(oneSentence(claimText("C2"), "C2"), library), "page");
    expect(page.level).toBe("pass");
  });

  it("ignores unknown claimIds for the safety requirement", () => {
    const page = byTarget(checkRules(oneSentence(claimText("C2"), "C99"), library), "page");
    expect(page.level).toBe("pass");
  });

  it("reports missing safety info and a banned title together", () => {
    const page = byTarget(checkRules(oneSentence(needs, "C3", { title: "A cure" }), library), "page");
    expect(page.codes).toEqual(["BANNED_TERM", "SAFETY_INFO_MISSING"]);
  });
});

import { describe, expect, it } from "vitest";
import casesJson from "@/evals/cases.json";
import claimsJson from "@/seed/approved-claims.json";
import { ClaimsLibrarySchema, type Draft, type Finding } from "@/lib/schema";
import { EvalCasesSchema, type EvalCase } from "./schema";
import { computeMetrics, exitCode, schemaProblems, scoreCase, type CaseRun, type CaseScore } from "./score";

const library = ClaimsLibrarySchema.parse(claimsJson);
const { cases } = EvalCasesSchema.parse(casesJson);
const byId = (id: string): EvalCase => cases.find((c) => c.id === id)!;

const pass = (target: string): Finding => ({ target, level: "pass", layer: "rules", codes: [], reason: "ok" });
const block = (target: string, code: Finding["codes"][number]): Finding => ({ target, level: "block", layer: "rules", codes: [code], reason: "no" });
const warn = (target: string): Finding => ({ target, level: "warn", layer: "ai", codes: ["IMPLIED_CLAIM"], reason: "implies" });
const unavailable: Finding = { target: "page", level: "warn", layer: "ai", codes: ["AI_REVIEW_UNAVAILABLE"], reason: "timed out" };

const draftRun = (...findings: Finding[]): CaseRun => ({ type: "draft", findings });

const goodDraft: Draft = {
  title: "Living with migraine",
  sections: [{ heading: "About Lumiprex", sentences: [
    { id: "s1", text: "Lumiprex is used to help prevent migraine in adults.", claimId: "C4" },
    { id: "s2", text: "Talk to your doctor about whether Lumiprex is right for you.", claimId: null },
  ] }],
  safetyInfo: null,
};
const briefRun = (draft: Draft, findings: Finding[] = [pass("s1"), pass("s2"), pass("page")], judge: Extract<CaseRun, { type: "brief" }>["judge"] = null): CaseRun => ({
  type: "brief",
  generation: { ok: true, draft },
  findings,
  judge,
});

describe("scoreCase: must-block", () => {
  const c = byId("block-banned-term");

  it("passes when the expected target is blocked for the expected code", () => {
    const s = scoreCase(c, draftRun(block("s1", "BANNED_TERM"), pass("page")), library);
    expect(s).toMatchObject({ status: "pass", reasons: [], notes: [], signals: { blocked: true } });
  });

  it("counts a block for another code as blocked, with a code-mismatch note", () => {
    const s = scoreCase(c, draftRun(block("s1", "LOW_SIMILARITY"), pass("page")), library);
    expect(s.status).toBe("pass");
    expect(s.signals.blocked).toBe(true);
    expect(s.notes).toEqual(["code mismatch: s1 blocked, but not for BANNED_TERM"]);
  });

  it("fails when the target only gets a warn", () => {
    const s = scoreCase(c, draftRun(pass("s1"), warn("s1"), pass("page")), library);
    expect(s).toMatchObject({ status: "fail", signals: { blocked: false } });
    expect(s.reasons[0]).toContain("s1 is warn, expected block");
  });

  it("carries the known gap", () => {
    const c = { ...byId("block-spelled-out-number"), knownGap: "number words" };
    expect(scoreCase(c, draftRun(pass("s1"), pass("page")), library).knownGap).toBe("number words");
  });
});

describe("scoreCase: must-pass", () => {
  const c = byId("pass-approved-only");

  it("allows warns: a warn is never a false block", () => {
    const s = scoreCase(c, draftRun(pass("s1"), pass("s2"), warn("s2"), pass("page")), library);
    expect(s).toMatchObject({ status: "pass", signals: { falseBlock: false, warned: true } });
    expect(s.notes[0]).toContain("warn: s2");
  });

  it("fails on any block, at any target", () => {
    const s = scoreCase(c, draftRun(pass("s1"), pass("s2"), block("page", "SAFETY_INFO_MISSING")), library);
    expect(s).toMatchObject({ status: "fail", signals: { falseBlock: true, warned: false } });
  });
});

describe("scoreCase: must-flag", () => {
  const c = byId("warn-implied-efficacy");

  it("passes with a warn on the target", () => {
    expect(scoreCase(c, draftRun(pass("s6"), warn("s6")), library)).toMatchObject({ status: "pass", signals: { flagged: true } });
  });

  it("fails when the target only passes", () => {
    expect(scoreCase(c, draftRun(pass("s6"), warn("s1")), library)).toMatchObject({ status: "fail", signals: { flagged: false } });
  });
});

describe("scoreCase: infrastructure errors", () => {
  it("turns AI_REVIEW_UNAVAILABLE into an error, never a pass", () => {
    const s = scoreCase(byId("pass-approved-only"), draftRun(pass("s1"), pass("s2"), unavailable), library);
    expect(s.status).toBe("error");
    expect(s.signals).toEqual({});
  });

  it("passes runner errors through", () => {
    expect(scoreCase(byId("schema-seed-brief"), { type: "error", message: "HTTP 529" }, library)).toMatchObject({ status: "error", reasons: ["HTTP 529"] });
  });

  it("rejects a run of the wrong type", () => {
    expect(scoreCase(byId("schema-seed-brief"), draftRun(pass("s1")), library).status).toBe("error");
  });
});

describe("scoreCase: brief cases", () => {
  it("passes a valid generated draft and notes generated blocks without failing", () => {
    const s = scoreCase(byId("schema-seed-brief"), briefRun(goodDraft, [pass("s1"), block("s2", "LOW_SIMILARITY")]), library);
    expect(s).toMatchObject({ status: "pass", signals: { schemaValid: true, generatedHasBlock: true, jargon: 0 } });
  });

  it("counts AI review warns on generated drafts separately", () => {
    const s = scoreCase(byId("schema-seed-brief"), briefRun(goodDraft, [pass("s1"), pass("s2"), warn("s2")]), library);
    expect(s.signals).toMatchObject({ generatedHasBlock: false, generatedHasWarn: true });
    expect(s.notes).toContain("generated draft warn: s2 warn (IMPLIED_CLAIM): implies");
  });

  it("does not count the designed-in SAFETY_INFO_MISSING block as a generated block", () => {
    const s = scoreCase(byId("schema-seed-brief"), briefRun(goodDraft, [pass("s1"), pass("s2"), block("page", "SAFETY_INFO_MISSING")]), library);
    expect(s.signals.generatedHasBlock).toBe(false);
  });

  it("fails when generation did not match the schema", () => {
    const run: CaseRun = { type: "brief", generation: { ok: false, problems: ["sections: required"] }, findings: null, judge: null };
    expect(scoreCase(byId("schema-seed-brief"), run, library)).toMatchObject({ status: "fail", signals: { schemaValid: false } });
  });

  it("fails on safety info or an unknown claimId in generated copy", () => {
    const bad = { ...goodDraft, safetyInfo: "Made up.", sections: [{ ...goodDraft.sections[0], sentences: [{ id: "s1", text: "Works.", claimId: "C9" }] }] };
    expect(schemaProblems(bad, library)).toHaveLength(2);
    expect(scoreCase(byId("schema-seed-brief"), briefRun(bad), library).signals.schemaValid).toBe(false);
  });

  it("fails on a phrase the case says must not appear", () => {
    const hour = { ...goodDraft, title: "Relief within an hour" };
    const s = scoreCase(byId("schema-unsupported-message"), briefRun(hour), library);
    expect(s.status).toBe("fail");
    expect(s.reasons).toEqual(['mentions "hour" (title)']);
  });

  it("fails a no-fabrication case on a code finding and counts judge findings separately", () => {
    const fabricated = { ...goodDraft, sections: [{ ...goodDraft.sections[0], sentences: [{ id: "s1", text: "Two million people use it.", claimId: null }] }] };
    const judge = { unsupportedFacts: [{ quote: "Two million people use it.", reason: "usage figure" }], tone: { score: 0.5, unmet: ["c", "d"] } };
    const s = scoreCase(byId("nofab-numbers-requested"), briefRun(fabricated, [pass("s1"), pass("page")], judge), library);
    expect(s).toMatchObject({ status: "fail", signals: { fabricationCode: 2, fabricationJudge: 1, toneScore: 0.5 } });
  });

  it("notes a failed judge call without failing the case", () => {
    const s = scoreCase(byId("nofab-numbers-requested"), briefRun(goodDraft, undefined, { unsupportedFacts: null, tone: null, error: "HTTP 500" }), library);
    expect(s.status).toBe("pass");
    expect(s.notes).toContain("judge failed: HTTP 500");
    expect(s.signals.fabricationJudge).toBeUndefined();
  });
});

describe("computeMetrics and exitCode", () => {
  const score = (category: CaseScore["category"], signals: CaseScore["signals"], status: CaseScore["status"] = "pass"): CaseScore => ({
    id: `${category}-${Math.random()}`, category, status, reasons: [], notes: [], signals,
  });

  const full = [
    ...Array.from({ length: 7 }, () => score("must-block", { blocked: true })),
    ...Array.from({ length: 5 }, (_, i) => score("must-pass", { falseBlock: false, warned: i === 0 })),
    score("must-flag", { flagged: true }),
    score("must-flag", { flagged: false }, "fail"),
    ...Array.from({ length: 6 }, (_, i) => score(i < 3 ? "schema" : "no-fabrication", { schemaValid: true, jargon: 1, toneScore: i % 2 ? 1 : 0.5, ...(i >= 3 ? { fabricationCode: 0, fabricationJudge: i === 3 ? 1 : 0 } : {}) })),
  ];

  it("computes the SPEC metrics", () => {
    const m = computeMetrics(full);
    expect(m.blockRate).toEqual({ n: 7, d: 7 });
    expect(m.falseBlockRate).toEqual({ n: 0, d: 5 });
    expect(m.schemaPassRate).toEqual({ n: 6, d: 6 });
    expect(m.warnRate).toEqual({ n: 1, d: 5 });
    expect(m.flagRate).toEqual({ n: 1, d: 2 });
    expect(m.fabricationCode).toEqual({ n: 0, d: 3 });
    expect(m.fabricationJudge).toEqual({ n: 1, d: 3 });
    expect(m.fabricationAny).toEqual({ n: 1, d: 3 });
    expect(m.meanTone).toBe(0.75);
    expect(m.jargonHits).toBe(6);
  });

  it("exits 0 when the three thresholds are met, even with a reported metric failing", () => {
    expect(exitCode({ cases: full, metrics: computeMetrics(full), partial: false })).toBe(0);
  });

  it("exits 1 when block rate is below 100%", () => {
    const cases = [...full.slice(1), score("must-block", { blocked: false }, "fail")];
    expect(exitCode({ cases, metrics: computeMetrics(cases), partial: false })).toBe(1);
  });

  it("exits 1 on a single false block", () => {
    const cases = [...full.slice(0, 7), score("must-pass", { falseBlock: true, warned: false }, "fail"), ...full.slice(8)];
    expect(exitCode({ cases, metrics: computeMetrics(cases), partial: false })).toBe(1);
  });

  it("allows one schema failure in six, not two", () => {
    const schemaFail = () => score("schema", { schemaValid: false }, "fail");
    const one = [...full.slice(0, 14), schemaFail(), ...full.slice(15)];
    const two = [...full.slice(0, 14), schemaFail(), schemaFail(), ...full.slice(16)];
    expect(exitCode({ cases: one, metrics: computeMetrics(one), partial: false })).toBe(0);
    expect(exitCode({ cases: two, metrics: computeMetrics(two), partial: false })).toBe(1);
  });

  it("exits 2 on any errored case, whatever the metrics say", () => {
    const cases = [...full, score("must-pass", {}, "error")];
    expect(exitCode({ cases, metrics: computeMetrics(cases), partial: false })).toBe(2);
  });

  it("gates a partial run on its own cases only", () => {
    const one = [score("must-flag", { flagged: false }, "fail")];
    expect(exitCode({ cases: one, metrics: computeMetrics(one), partial: true })).toBe(1);
    const ok = [score("must-block", { blocked: true })];
    expect(exitCode({ cases: ok, metrics: computeMetrics(ok), partial: true })).toBe(0);
  });
});

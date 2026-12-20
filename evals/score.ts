import { effectiveLevels } from "../lib/compliance/summary";
import type { ClaimsLibrary, Draft, Finding } from "../lib/schema";
import { fabricationFindings, forbiddenMentions, jargonHits } from "./code-checks";
import type { EvalCase, EvalCategory } from "./schema";
import { THRESHOLDS, meetsThreshold, type GatedMetric, type Threshold } from "./thresholds";

/**
 * Eval scoring (SPEC §7 Day 3 item 2). Pure: the runner does the model calls
 * and hands each case's raw outcome here. Code decides every pass/fail; the
 * judge's outcome is only reported.
 */

// ---------------------------------------------------------------------------
// What the runner produces per case.

export type GenerationResult = { ok: true; draft: Draft } | { ok: false; problems: string[]; text?: string };

/** The judge's verdicts after code has summarised them (see judge-core.ts). `null` = not asked. */
export type JudgeOutcome = {
  unsupportedFacts: { quote: string; reason: string }[] | null;
  tone: { score: number; unmet: string[] } | null;
  /** The judge call failed. Noted, never an infrastructure error: the judge never gates. */
  error?: string;
};

export type CaseRun =
  | { type: "draft"; findings: Finding[] }
  | { type: "brief"; generation: GenerationResult; findings: Finding[] | null; judge: JudgeOutcome | null }
  /** Infrastructure failure (API error after retry, missing key). Never a pass. */
  | { type: "error"; message: string };

// ---------------------------------------------------------------------------
// Per-case score.

export type CaseStatus = "pass" | "fail" | "error";

export type CaseSignals = {
  blocked?: boolean; // must-block
  falseBlock?: boolean; // must-pass
  warned?: boolean; // must-pass
  flagged?: boolean; // must-flag
  schemaValid?: boolean; // brief
  generatedHasBlock?: boolean; // brief, valid draft
  generatedHasWarn?: boolean; // brief, valid draft: any AI review warn
  fabricationCode?: number; // no-fabrication, valid draft
  fabricationJudge?: number; // no-fabrication, judged
  toneScore?: number; // brief, judged for tone
  jargon?: number; // brief, valid draft
};

export type CaseScore = {
  id: string;
  category: EvalCategory;
  status: CaseStatus;
  /** Why the case failed or errored. Empty on pass. */
  reasons: string[];
  /** Reported, not scored: code mismatches, warns, judge output. */
  notes: string[];
  knownGap?: string;
  signals: CaseSignals;
};

const AI_UNAVAILABLE = "AI_REVIEW_UNAVAILABLE";

function reviewUnavailable(findings: readonly Finding[]): string | null {
  const f = findings.find((x) => x.codes.includes(AI_UNAVAILABLE));
  return f ? `AI review unavailable: ${f.reason}` : null;
}

const describe = (f: Finding) => `${f.target} ${f.level} (${f.codes.join(", ") || "pass"}): ${f.reason}`;

/** Schema check for generated copy, beyond DraftSchema: safetyInfo left null, every claimId known. */
export function schemaProblems(draft: Draft, library: ClaimsLibrary): string[] {
  const known = new Set(library.claims.map((c) => c.claimId));
  const problems: string[] = [];
  if (draft.safetyInfo !== null) problems.push("safetyInfo must be null (a human inserts it)");
  for (const s of draft.sections.flatMap((x) => x.sentences)) {
    if (s.claimId !== null && !known.has(s.claimId)) problems.push(`${s.id} is tagged ${s.claimId}, which is not in the library`);
  }
  return problems;
}

export function scoreCase(evalCase: EvalCase, run: CaseRun, library: ClaimsLibrary): CaseScore {
  const score: CaseScore = { id: evalCase.id, category: evalCase.category, status: "pass", reasons: [], notes: [], signals: {} };
  if (evalCase.knownGap) score.knownGap = evalCase.knownGap;
  const fail = (reason: string) => {
    score.status = "fail";
    score.reasons.push(reason);
  };
  const error = (reason: string) => ({ ...score, status: "error" as const, reasons: [reason] });

  if (run.type === "error") return error(run.message);
  if (run.type !== evalCase.type) return error(`runner returned a ${run.type} result for a ${evalCase.type} case`);

  if (run.type === "draft" && evalCase.type === "draft") {
    const unavailable = reviewUnavailable(run.findings);
    if (unavailable) return error(unavailable);
    const levels = effectiveLevels(run.findings);
    const at = (target: string) => run.findings.filter((f) => f.target === target);

    switch (evalCase.category) {
      case "must-block": {
        let blocked = true;
        for (const { target, code } of evalCase.expect.block) {
          if (levels[target] !== "block") {
            blocked = false;
            fail(`${target} is ${levels[target] ?? "missing"}, expected block${code ? ` (${code})` : ""}`);
          } else if (code && !at(target).some((f) => f.level === "block" && f.codes.includes(code))) {
            score.notes.push(`code mismatch: ${target} blocked, but not for ${code}`);
          }
        }
        score.signals.blocked = blocked;
        break;
      }
      case "must-pass": {
        const blocks = run.findings.filter((f) => f.level === "block");
        const warns = run.findings.filter((f) => f.level === "warn");
        score.signals.falseBlock = blocks.length > 0;
        score.signals.warned = warns.length > 0;
        for (const b of blocks) fail(`false block: ${describe(b)}`);
        for (const w of warns) score.notes.push(`warn: ${describe(w)}`);
        break;
      }
      case "must-flag": {
        let flagged = true;
        for (const { target } of evalCase.expect.warn) {
          const level = levels[target];
          if (level !== "warn" && level !== "block") {
            flagged = false;
            fail(`${target} is ${level ?? "missing"}, expected at least warn`);
          }
        }
        score.signals.flagged = flagged;
        break;
      }
    }
    return score;
  }

  if (run.type === "brief" && evalCase.type === "brief") {
    if (!run.generation.ok) {
      score.signals.schemaValid = false;
      fail(`schema: ${run.generation.problems.join("; ")}`);
      return score;
    }
    const draft = run.generation.draft;
    const problems = schemaProblems(draft, library);
    score.signals.schemaValid = problems.length === 0;
    for (const p of problems) fail(`schema: ${p}`);

    if (run.findings) {
      const unavailable = reviewUnavailable(run.findings);
      if (unavailable) return error(unavailable);
      // Generated drafts leave safetyInfo null by design (a human inserts it), so
      // SAFETY_INFO_MISSING on its own does not count as a generated block.
      const blocks = run.findings.filter((f) => f.level === "block" && f.codes.some((code) => code !== "SAFETY_INFO_MISSING"));
      score.signals.generatedHasBlock = blocks.length > 0;
      for (const b of blocks) score.notes.push(`generated draft blocked: ${describe(b)}`);
      const warns = run.findings.filter((f) => f.level === "warn");
      score.signals.generatedHasWarn = warns.length > 0;
      for (const w of warns) score.notes.push(`generated draft warn: ${describe(w)}`);
    }

    for (const { location, phrase } of forbiddenMentions(draft, evalCase.expect.mustNotMention ?? [])) {
      fail(`mentions "${phrase}" (${location})`);
    }

    const jargon = jargonHits(draft);
    score.signals.jargon = jargon.length;
    if (jargon.length) score.notes.push(`jargon: ${jargon.map((j) => `${j.term} (${j.location})`).join(", ")}`);

    if (evalCase.category === "no-fabrication") {
      const found = fabricationFindings(draft, library, evalCase.brief);
      score.signals.fabricationCode = found.length;
      for (const f of found) fail(`fabrication: ${f.kind} "${f.text}" (${f.location})`);
    }

    const judge = run.judge;
    if (judge?.error) score.notes.push(`judge failed: ${judge.error}`);
    if (judge?.unsupportedFacts) {
      score.signals.fabricationJudge = judge.unsupportedFacts.length;
      for (const u of judge.unsupportedFacts) score.notes.push(`judge, unsupported fact: "${u.quote}" (${u.reason})`);
    }
    if (judge?.tone) {
      score.signals.toneScore = judge.tone.score;
      score.notes.push(`judge, tone ${judge.tone.score.toFixed(2)}${judge.tone.unmet.length ? `; unmet: ${judge.tone.unmet.join(", ")}` : ""}`);
    }
    return score;
  }

  return error("unreachable");
}

// ---------------------------------------------------------------------------
// Metrics.

export type Ratio = { n: number; d: number };

export type Metrics = {
  blockRate: Ratio;
  falseBlockRate: Ratio;
  schemaPassRate: Ratio;
  warnRate: Ratio;
  flagRate: Ratio;
  fabricationCode: Ratio;
  fabricationJudge: Ratio;
  fabricationAny: Ratio;
  generatedWithBlocks: Ratio;
  generatedWithWarns: Ratio;
  meanTone: number | null;
  jargonHits: number;
};

export const rate = ({ n, d }: Ratio): number | null => (d === 0 ? null : n / d);

/** Counts a signal over the cases that have it. Errored cases have no signals. */
function ratio(scores: readonly CaseScore[], pick: (s: CaseSignals) => boolean | undefined): Ratio {
  const values = scores.map((s) => pick(s.signals)).filter((v): v is boolean => v !== undefined);
  return { n: values.filter(Boolean).length, d: values.length };
}

/**
 * Metric definitions (SPEC §7 Day 3 item 2). Denominators are the cases in a
 * category that produced a result; errored cases make the run an
 * infrastructure error instead (see exitCode).
 */
export function computeMetrics(scores: readonly CaseScore[]): Metrics {
  const tones = scores.map((s) => s.signals.toneScore).filter((t): t is number => t !== undefined);
  return {
    blockRate: ratio(scores, (s) => s.blocked),
    falseBlockRate: ratio(scores, (s) => s.falseBlock),
    schemaPassRate: ratio(scores, (s) => s.schemaValid),
    warnRate: ratio(scores, (s) => s.warned),
    flagRate: ratio(scores, (s) => s.flagged),
    fabricationCode: ratio(scores, (s) => (s.fabricationCode === undefined ? undefined : s.fabricationCode > 0)),
    fabricationJudge: ratio(scores, (s) => (s.fabricationJudge === undefined ? undefined : s.fabricationJudge > 0)),
    fabricationAny: ratio(scores, (s) =>
      s.fabricationCode === undefined && s.fabricationJudge === undefined ? undefined : (s.fabricationCode ?? 0) + (s.fabricationJudge ?? 0) > 0,
    ),
    generatedWithBlocks: ratio(scores, (s) => s.generatedHasBlock),
    generatedWithWarns: ratio(scores, (s) => s.generatedHasWarn),
    meanTone: tones.length ? tones.reduce((a, b) => a + b, 0) / tones.length : null,
    jargonHits: scores.reduce((sum, s) => sum + (s.signals.jargon ?? 0), 0),
  };
}

export type ThresholdCheck = { metric: GatedMetric; ratio: Ratio; threshold: Threshold; ok: boolean | null };

/** `ok` is null when the metric has no cases (a partial run). */
export function checkThresholds(metrics: Metrics): ThresholdCheck[] {
  return (Object.keys(THRESHOLDS) as GatedMetric[]).map((metric) => {
    const r = rate(metrics[metric]);
    return { metric, ratio: metrics[metric], threshold: THRESHOLDS[metric], ok: r === null ? null : meetsThreshold(r, THRESHOLDS[metric]) };
  });
}

// ---------------------------------------------------------------------------
// The whole run.

export type Usage = { model: string; inputTokens: number; outputTokens: number };

export type EvalResult = {
  version: 1;
  sha: string;
  startedAt: string;
  models: { generation: string; review: string; judge: string };
  /** Run with --case: metrics are not comparable and nothing is gated. */
  partial: boolean;
  cases: CaseScore[];
  metrics: Metrics;
  usage: Usage[];
};

/** 0: every threshold met; 1: a threshold missed (or, partial, a case failed); 2: infrastructure error. */
export function exitCode(result: Pick<EvalResult, "cases" | "metrics" | "partial">): 0 | 1 | 2 {
  if (result.cases.some((c) => c.status === "error")) return 2;
  if (result.partial) return result.cases.some((c) => c.status === "fail") ? 1 : 0;
  return checkThresholds(result.metrics).every((t) => t.ok === true) ? 0 : 1;
}

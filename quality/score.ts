/**
 * Scoring for `npm run quality`: gates and medians. Pure.
 * Changing a gate is a decision: record it in NOTES.md.
 */
export const GATES = {
  /** axe WCAG A/AA violations, over all scans. */
  maxAxeViolations: 0,
  /** Lighthouse accessibility score (0–1), per page. */
  minAccessibility: 0.95,
} as const;

export type AxeIssue = { rule: string; impact: string; help: string; helpUrl: string; elements: string[] };

export type AxeScan = {
  target: string;
  viewport: string;
  colorScheme: string;
  violations: AxeIssue[];
  /** Results axe could not decide. Reported, not gated. */
  needsReview: AxeIssue[];
};

/** Scores are 0–1, times in ms; CLS has no unit. */
export type LighthouseValues = {
  performance: number;
  accessibility: number;
  lcp: number;
  cls: number;
  tbt: number;
};

export type LighthousePage = { path: string; runs: LighthouseValues[]; median: LighthouseValues };

export type QualityResult = {
  version: 1;
  sha: string;
  startedAt: string;
  axe: AxeScan[];
  lighthouse: LighthousePage[];
};

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error("median of no values");
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The median of each value on its own, so one slow run cannot decide any of them. */
export function medianValues(runs: readonly LighthouseValues[]): LighthouseValues {
  const of = (key: keyof LighthouseValues) => median(runs.map((r) => r[key]));
  return { performance: of("performance"), accessibility: of("accessibility"), lcp: of("lcp"), cls: of("cls"), tbt: of("tbt") };
}

export type Gate = { label: string; ok: boolean; detail: string };

/** Every gate with its outcome. Throws when there is nothing to judge: no data is not a pass. */
export function checkGates(result: QualityResult): Gate[] {
  if (result.axe.length === 0 || result.lighthouse.length === 0) throw new Error("No axe or Lighthouse results to judge.");
  const violations = result.axe.reduce((n, s) => n + s.violations.length, 0);
  return [
    {
      label: "axe WCAG A/AA violations",
      ok: violations <= GATES.maxAxeViolations,
      detail: `${violations} in ${result.axe.length} scans`,
    },
    ...result.lighthouse.map((p) => ({
      label: `Lighthouse accessibility, ${p.path}`,
      ok: p.median.accessibility >= GATES.minAccessibility,
      detail: String(Math.round(p.median.accessibility * 100)),
    })),
  ];
}

/** 0 all gates met, 1 a gate missed. The runner uses 2 for infrastructure errors. */
export const exitCode = (result: QualityResult): 0 | 1 => (checkGates(result).every((g) => g.ok) ? 0 : 1);

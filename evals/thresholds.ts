/**
 * CI thresholds (SPEC §7 Day 3 item 2). Shared by the runner and the PR
 * comment. Changing one is a decision: record it in NOTES.md.
 */
export type Threshold = { op: "=" | ">="; value: number };

export const THRESHOLDS = {
  /** Every must-block case blocked. Deterministic: only the rules layer blocks. */
  blockRate: { op: "=", value: 1 },
  /** No must-pass case blocked. Deterministic for the same reason. */
  falseBlockRate: { op: "=", value: 0 },
  /** At most 1 of 6 generated drafts may fail the schema check: generation is non-deterministic. */
  schemaPassRate: { op: ">=", value: 0.8 },
} as const satisfies Record<string, Threshold>;

export type GatedMetric = keyof typeof THRESHOLDS;

export function meetsThreshold(rate: number, { op, value }: Threshold): boolean {
  return op === "=" ? rate === value : rate >= value;
}

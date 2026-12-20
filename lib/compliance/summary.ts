import { mostSevere, type Finding, type FindingLevel } from "../schema";

/** The effective level per target: the most severe of its findings (block > warn > pass). */
export function effectiveLevels(findings: readonly Finding[]): Record<string, FindingLevel> {
  const byTarget: Record<string, FindingLevel> = {};
  for (const f of findings) byTarget[f.target] = mostSevere([byTarget[f.target] ?? "pass", f.level]);
  return byTarget;
}

/** How many targets end up at each level. */
export function countLevels(levels: Record<string, FindingLevel>): Record<FindingLevel, number> {
  const counts: Record<FindingLevel, number> = { pass: 0, warn: 0, block: 0 };
  for (const level of Object.values(levels)) counts[level] += 1;
  return counts;
}

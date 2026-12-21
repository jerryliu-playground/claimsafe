import { checkGates, exitCode, GATES, type AxeIssue, type AxeScan, type LighthouseValues, type QualityResult } from "./score";

/** Renders a quality result: the PR comment (markdown) and the console summary. Pure. */

/** Hidden marker the CI job uses to find and update its one PR comment. */
export const COMMENT_MARKER = "<!-- claimsafe-quality -->";

const MAX_ELEMENTS = 5;

const score = (v: number) => String(Math.round(v * 100));
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const millis = (ms: number) => `${Math.round(ms)} ms`;

const VITALS: { key: keyof LighthouseValues; label: string; format: (v: number) => string }[] = [
  { key: "performance", label: "Performance", format: score },
  { key: "lcp", label: "LCP", format: seconds },
  { key: "cls", label: "CLS", format: (v) => v.toFixed(3) },
  { key: "tbt", label: "TBT", format: millis },
];

export type IssueGroup = AxeIssue & { target: string; where: string[] };

/** One entry per page and rule, listing the scans and elements it was found in. */
export function groupIssues(scans: readonly AxeScan[], kind: "violations" | "needsReview"): IssueGroup[] {
  const groups = new Map<string, IssueGroup>();
  for (const scan of scans) {
    for (const issue of scan[kind]) {
      const key = `${scan.target}\n${issue.rule}`;
      const where = `${scan.viewport} ${scan.colorScheme}`;
      const group = groups.get(key);
      if (group) {
        group.where.push(where);
        group.elements = [...new Set([...group.elements, ...issue.elements])];
      } else {
        groups.set(key, { ...issue, target: scan.target, where: [where] });
      }
    }
  }
  return [...groups.values()];
}

function elementList(elements: readonly string[]): string {
  const shown = elements.slice(0, MAX_ELEMENTS).map((e) => `\`${e.replaceAll("`", "'")}\``);
  const more = elements.length - shown.length;
  return shown.join(", ") + (more > 0 ? ` and ${more} more` : "");
}

const statusLine = (result: QualityResult) => (exitCode(result) === 0 ? "✅ All gates met." : "❌ A gate was missed.");

export function renderMarkdown(result: QualityResult): string {
  const lines = [COMMENT_MARKER, "## Accessibility and performance", "", statusLine(result), ""];

  lines.push("| Gate | Result | Required | |", "| --- | --- | --- | --- |");
  for (const [i, gate] of checkGates(result).entries()) {
    const required = i === 0 ? String(GATES.maxAxeViolations) : `≥ ${score(GATES.minAccessibility)}`;
    lines.push(`| ${gate.label} | ${gate.detail} | ${required} | ${gate.ok ? "✅" : "❌"} |`);
  }

  const violations = groupIssues(result.axe, "violations");
  if (violations.length > 0) {
    lines.push("", "**axe violations**", "");
    for (const v of violations) {
      lines.push(`- **${v.target}**: [${v.rule}](${v.helpUrl}) (${v.impact}), ${v.help}. In ${v.where.join(", ")}: ${elementList(v.elements)}`);
    }
  }

  const runs = result.lighthouse[0].runs.length;
  lines.push("", `Reported, not gated (Lighthouse mobile, median of ${runs} runs; varies with the machine):`, "");
  lines.push(`| Page | ${VITALS.map((v) => v.label).join(" | ")} |`, `| --- |${" --- |".repeat(VITALS.length)}`);
  for (const p of result.lighthouse) lines.push(`| \`${p.path}\` | ${VITALS.map((v) => v.format(p.median[v.key])).join(" | ")} |`);

  const review = groupIssues(result.axe, "needsReview");
  if (review.length > 0) {
    lines.push("", `<details><summary>axe could not decide: ${review.length}, for a human to check</summary>`, "");
    for (const r of review) lines.push(`- **${r.target}**: [${r.rule}](${r.helpUrl}), in ${r.where.join(", ")}: ${elementList(r.elements)}`);
    lines.push("", "</details>");
  }

  lines.push("", `This run: \`${result.sha.slice(0, 7)}\``);
  return lines.join("\n") + "\n";
}

export function renderConsole(result: QualityResult): string {
  const lines = checkGates(result).map((g) => `${g.ok ? "  ok" : "MISS"} ${g.label}: ${g.detail}`);
  for (const v of groupIssues(result.axe, "violations")) {
    lines.push(`     - ${v.target}: ${v.rule} (${v.impact}) in ${v.where.join(", ")}`, ...v.elements.map((e) => `         ${e}`));
  }
  for (const p of result.lighthouse) {
    lines.push(`     ${p.path}: ${VITALS.map((v) => `${v.label} ${v.format(p.median[v.key])}`).join(", ")}`);
  }
  for (const r of groupIssues(result.axe, "needsReview")) {
    lines.push(`     needs review: ${r.target}: ${r.rule}, ${r.elements.length} element(s) (listed in quality/results/latest.json)`);
  }
  return [...lines, "", statusLine(result)].join("\n");
}

import { checkThresholds, exitCode, rate, type EvalResult, type Metrics, type Ratio, type Usage } from "./score";
import { THRESHOLDS, type GatedMetric } from "./thresholds";

/**
 * Renders an eval result: the PR comment (markdown, compared against main)
 * and the console summary. Pure.
 */

/** Hidden marker the CI job uses to find and update its one PR comment. */
export const COMMENT_MARKER = "<!-- claimsafe-evals -->";

/** List prices in USD per million tokens (Claude docs, checked 2026-12-19). Haiku 5.5's are "from" prices. */
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

export function estimateCostUsd(usage: readonly Usage[]): number | null {
  let total = 0;
  for (const u of usage) {
    const price = PRICES[u.model];
    if (!price) return null;
    total += (u.inputTokens * price.input + u.outputTokens * price.output) / 1_000_000;
  }
  return total;
}

const pct = (r: number) => `${Math.round(r * 100)}%`;

export function formatRatio(r: Ratio): string {
  const v = rate(r);
  return v === null ? "n/a" : `${r.n}/${r.d} (${pct(v)})`;
}

/** Difference in percentage points, signed; blank when either side is missing. */
export function formatDelta(current: Ratio, main: Ratio | undefined): string {
  const a = rate(current);
  const b = main ? rate(main) : null;
  if (a === null || b === null) return "";
  const d = Math.round((a - b) * 100);
  return d === 0 ? "0" : `${d > 0 ? "+" : "−"}${Math.abs(d)} pp`;
}

const LABELS: Record<GatedMetric, string> = {
  blockRate: "Block rate",
  falseBlockRate: "False-block rate",
  schemaPassRate: "Schema pass rate",
};

const REPORTED: { key: keyof Metrics; label: string }[] = [
  { key: "warnRate", label: "Warn rate on compliant copy" },
  { key: "flagRate", label: "Flag rate (implied claims)" },
  { key: "fabricationCode", label: "Fabrication, code checks" },
  { key: "fabricationJudge", label: "Fabrication, judge" },
  { key: "generatedWithBlocks", label: "Generated drafts with blocks" },
  { key: "generatedWithWarns", label: "Generated drafts with warns" },
];

const formatThreshold = (m: GatedMetric) => `${THRESHOLDS[m].op === "=" ? "=" : "≥"} ${pct(THRESHOLDS[m].value)}`;
const tone = (m: Metrics | undefined) => (m?.meanTone == null ? "n/a" : m.meanTone.toFixed(2));
const cost = (r: EvalResult) => {
  const c = estimateCostUsd(r.usage);
  return c === null ? "unknown" : `~$${c.toFixed(2)}`;
};
const tokens = (r: EvalResult) => r.usage.reduce((s, u) => s + u.inputTokens + u.outputTokens, 0).toLocaleString("en-US");

const STATUS_LINE: Record<0 | 1 | 2, string> = {
  0: "✅ All thresholds met.",
  1: "❌ A threshold was missed.",
  2: "⚠️ Infrastructure error: these numbers are not a real result. See the errored cases.",
};

/** The PR comment body. `main` is the latest successful main run, or null if there is none yet. */
export function renderMarkdown(current: EvalResult, main: EvalResult | null): string {
  const code = exitCode(current);
  const mainCol = (r: Ratio | undefined) => (main ? formatRatio(r ?? { n: 0, d: 0 }) : "no main run yet");
  const lines: string[] = [COMMENT_MARKER, "## ClaimSafe evals", "", STATUS_LINE[code]];
  if (current.partial) lines.push("", "_Partial run (`--case`): not comparable with main._");

  lines.push("", "| Metric | This PR | main | Δ | Threshold | |", "| --- | --- | --- | --- | --- | --- |");
  for (const t of checkThresholds(current.metrics)) {
    const m = main?.metrics[t.metric];
    const icon = t.ok === null ? "–" : t.ok ? "✅" : "❌";
    lines.push(`| ${LABELS[t.metric]} | ${formatRatio(t.ratio)} | ${mainCol(m)} | ${formatDelta(t.ratio, m)} | ${formatThreshold(t.metric)} | ${icon} |`);
  }

  lines.push("", "Reported, not gated:", "", "| Metric | This PR | main | Δ |", "| --- | --- | --- | --- |");
  for (const { key, label } of REPORTED) {
    const c = current.metrics[key] as Ratio;
    const m = main?.metrics[key] as Ratio | undefined;
    lines.push(`| ${label} | ${formatRatio(c)} | ${mainCol(m)} | ${formatDelta(c, m)} |`);
  }
  lines.push(`| Mean tone score (0–1) | ${tone(current.metrics)} | ${main ? tone(main.metrics) : "no main run yet"} | |`);
  lines.push(`| Jargon hits | ${current.metrics.jargonHits} | ${main ? main.metrics.jargonHits : "no main run yet"} | |`);
  lines.push(`| Tokens / est. cost | ${tokens(current)} / ${cost(current)} | ${main ? `${tokens(main)} / ${cost(main)}` : "no main run yet"} | |`);

  const notPassing = current.cases.filter((c) => c.status !== "pass");
  lines.push("", "<details><summary>Cases: " + `${current.cases.length - notPassing.length}/${current.cases.length} pass` + "</summary>", "");
  for (const c of current.cases) {
    const icon = c.status === "pass" ? "✅" : c.status === "fail" ? "❌" : "⚠️";
    lines.push(`- ${icon} \`${c.id}\` (${c.category})${c.knownGap ? " · known gap" : ""}`);
    for (const r of c.reasons) lines.push(`  - ${r}`);
    for (const n of c.notes) lines.push(`  - _${n}_`);
  }
  lines.push(
    "",
    `This run: \`${current.sha.slice(0, 7)}\`${main ? ` · main: \`${main.sha.slice(0, 7)}\`` : ""} · models: generation \`${current.models.generation}\`, review \`${current.models.review}\`, judge \`${current.models.judge}\``,
    "",
    "</details>",
  );
  return lines.join("\n") + "\n";
}

/** The console summary printed by `npm run eval`. */
export function renderConsole(result: EvalResult): string {
  const lines: string[] = [];
  const width = Math.max(...result.cases.map((c) => c.id.length));
  for (const c of result.cases) {
    const tag = c.status === "pass" ? "PASS " : c.status === "fail" ? "FAIL " : "ERROR";
    const first = c.reasons[0] ?? (c.notes[0] ? `(${c.notes[0]})` : "");
    lines.push(`${tag} ${c.id.padEnd(width)}  ${first}${c.knownGap && c.status !== "pass" ? "  [known gap]" : ""}`);
  }
  lines.push("");
  for (const t of checkThresholds(result.metrics)) {
    const icon = t.ok === null ? "  -" : t.ok ? " ok" : "MISS";
    lines.push(`${icon.padStart(4)} ${LABELS[t.metric].padEnd(28)} ${formatRatio(t.ratio).padEnd(12)} threshold ${formatThreshold(t.metric)}`);
  }
  for (const { key, label } of REPORTED) lines.push(`     ${label.padEnd(28)} ${formatRatio(result.metrics[key] as Ratio)}`);
  lines.push(`     ${"Mean tone score (0–1)".padEnd(28)} ${tone(result.metrics)}`);
  lines.push(`     ${"Jargon hits".padEnd(28)} ${result.metrics.jargonHits}`);
  lines.push(`     ${"Tokens / est. cost".padEnd(28)} ${tokens(result)} / ${cost(result)}`);
  if (result.partial) lines.push("", "Partial run (--case): metrics are not comparable; nothing written for CI.");
  lines.push("", STATUS_LINE[exitCode(result)]);
  return lines.join("\n");
}

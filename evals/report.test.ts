import { describe, expect, it } from "vitest";
import { COMMENT_MARKER, estimateCostUsd, formatDelta, formatRatio, renderConsole, renderMarkdown } from "./report";
import { computeMetrics, type CaseScore, type EvalResult } from "./score";

const cases: CaseScore[] = [
  { id: "block-a", category: "must-block", status: "pass", reasons: [], notes: [], signals: { blocked: true } },
  { id: "block-b", category: "must-block", status: "fail", reasons: ["s1 is pass, expected block"], notes: [], knownGap: "number words", signals: { blocked: false } },
  { id: "pass-a", category: "must-pass", status: "pass", reasons: [], notes: ["warn: title"], signals: { falseBlock: false, warned: true } },
  { id: "schema-a", category: "schema", status: "pass", reasons: [], notes: [], signals: { schemaValid: true, toneScore: 0.5, jargon: 2 } },
];

const result = (over: Partial<EvalResult> = {}): EvalResult => ({
  version: 1,
  sha: "abcdef1234567",
  startedAt: "2026-12-19T00:00:00.000Z",
  models: { generation: "claude-sonnet-5-5", review: "claude-sonnet-5-5", judge: "claude-haiku-5-5" },
  partial: false,
  cases,
  metrics: computeMetrics(cases),
  usage: [
    { model: "claude-sonnet-5-5", inputTokens: 100_000, outputTokens: 10_000 },
    { model: "claude-haiku-5-5", inputTokens: 10_000, outputTokens: 1_000 },
  ],
  ...over,
});

describe("formatting", () => {
  it("formats ratios with counts", () => {
    expect(formatRatio({ n: 6, d: 7 })).toBe("6/7 (86%)");
    expect(formatRatio({ n: 0, d: 0 })).toBe("n/a");
  });

  it("formats deltas in percentage points", () => {
    expect(formatDelta({ n: 7, d: 7 }, { n: 6, d: 7 })).toBe("+14 pp");
    expect(formatDelta({ n: 1, d: 5 }, { n: 2, d: 5 })).toBe("−20 pp");
    expect(formatDelta({ n: 1, d: 5 }, { n: 1, d: 5 })).toBe("0");
    expect(formatDelta({ n: 1, d: 5 }, undefined)).toBe("");
  });

  it("estimates cost from list prices, or says unknown for an unpriced model", () => {
    expect(estimateCostUsd(result().usage)).toBeCloseTo(0.2 + 0.1 + 0.001 + 0.0005);
    expect(estimateCostUsd([{ model: "other", inputTokens: 1, outputTokens: 1 }])).toBeNull();
  });
});

describe("renderMarkdown", () => {
  it("starts with the marker and shows the three gated metrics against main", () => {
    const main = result({ sha: "1234567abcdef", cases: [cases[0]], metrics: computeMetrics([cases[0]]) });
    const md = renderMarkdown(result(), main);
    expect(md.startsWith(COMMENT_MARKER)).toBe(true);
    expect(md).toContain("| Block rate | 1/2 (50%) | 1/1 (100%) | −50 pp | = 100% | ❌ |");
    expect(md).toContain("| False-block rate | 0/1 (0%) | n/a |  | = 0% | ✅ |");
    expect(md).toContain("| Schema pass rate | 1/1 (100%) | n/a |  | ≥ 80% | ✅ |");
    expect(md).toContain("❌ A threshold was missed.");
    expect(md).toContain("main: `1234567`");
  });

  it("says so when there is no main run yet", () => {
    expect(renderMarkdown(result(), null)).toContain("| Block rate | 1/2 (50%) | no main run yet |  | = 100% | ❌ |");
  });

  it("lists failing cases with reasons, known gaps and notes", () => {
    const md = renderMarkdown(result(), null);
    expect(md).toContain("- ❌ `block-b` (must-block) · known gap");
    expect(md).toContain("  - s1 is pass, expected block");
    expect(md).toContain("  - _warn: title_");
  });

  it("flags an infrastructure error as not a real result", () => {
    const errored = [...cases, { id: "x", category: "schema", status: "error", reasons: ["HTTP 529"], notes: [], signals: {} } satisfies CaseScore];
    expect(renderMarkdown(result({ cases: errored }), null)).toContain("Infrastructure error");
  });
});

describe("renderConsole", () => {
  it("prints one line per case and the thresholds", () => {
    const out = renderConsole(result());
    expect(out).toMatch(/FAIL  block-b\s+s1 is pass, expected block {2}\[known gap\]/);
    expect(out).toMatch(/MISS Block rate\s+1\/2 \(50%\)/);
    expect(out).toContain("Mean tone score (0–1)        0.50");
  });

  it("labels partial runs", () => {
    expect(renderConsole(result({ partial: true }))).toContain("Partial run (--case)");
  });
});

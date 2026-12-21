import { describe, expect, it } from "vitest";
import { COMMENT_MARKER, groupIssues, renderConsole, renderMarkdown } from "./report";
import { checkGates, exitCode, median, medianValues, type AxeIssue, type AxeScan, type LighthouseValues, type QualityResult } from "./score";
import { AXE_TARGETS, COLOR_SCHEMES, VIEWPORTS } from "./targets";

const good: LighthouseValues = { performance: 0.98, accessibility: 1, lcp: 2300, cls: 0, tbt: 20 };
const contrast: AxeIssue = { rule: "color-contrast", impact: "serious", help: "Contrast must be sufficient", helpUrl: "https://example.com/rule", elements: ["main > p"] };

const scan = (over: Partial<AxeScan> = {}): AxeScan => ({ target: "home", viewport: "desktop", colorScheme: "light", violations: [], needsReview: [], ...over });
const result = (over: Partial<QualityResult> = {}): QualityResult => ({
  version: 1,
  sha: "abcdef1234567",
  startedAt: "2026-12-20T00:00:00Z",
  axe: [scan()],
  lighthouse: [{ path: "/lumiprex", runs: [good, good, good], median: good }],
  ...over,
});
const withAccessibility = (accessibility: number) =>
  result({ lighthouse: [{ path: "/lumiprex", runs: [good], median: { ...good, accessibility } }] });

describe("median", () => {
  it("sorts numerically and handles odd and even counts", () => {
    expect(median([100, 9, 20])).toBe(20);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
  it("refuses an empty list", () => expect(() => median([])).toThrow());
  it("takes each value's own median, without changing the runs", () => {
    const runs = [
      { ...good, lcp: 9000, tbt: 10 },
      { ...good, lcp: 2000, tbt: 500 },
      { ...good, lcp: 2100, tbt: 30 },
    ];
    expect(medianValues(runs)).toEqual({ ...good, lcp: 2100, tbt: 30 });
    expect(runs[0].lcp).toBe(9000);
  });
});

describe("gates", () => {
  it("pass on clean results", () => expect(exitCode(result())).toBe(0));
  it("fail on a single axe violation in any scan", () => {
    expect(exitCode(result({ axe: [scan(), scan({ violations: [contrast] })] }))).toBe(1);
  });
  it("do not fail on results axe could not decide", () => expect(exitCode(result({ axe: [scan({ needsReview: [contrast] })] }))).toBe(0));
  it("accept accessibility 95 and refuse 94", () => {
    expect(exitCode(withAccessibility(0.95))).toBe(0);
    expect(exitCode(withAccessibility(0.94))).toBe(1);
  });
  it("fail when only one of several pages misses", () => {
    const both = [...result().lighthouse, ...withAccessibility(0.5).lighthouse];
    expect(exitCode(result({ lighthouse: both }))).toBe(1);
  });
  it("ignore performance", () => {
    const slow = { ...good, performance: 0.1, lcp: 20000 };
    expect(exitCode(result({ lighthouse: [{ path: "/", runs: [slow], median: slow }] }))).toBe(0);
  });
  it("throw without data: an empty run is an infrastructure error, not a pass", () => {
    expect(() => checkGates(result({ axe: [] }))).toThrow();
    expect(() => checkGates(result({ lighthouse: [] }))).toThrow();
  });
});

describe("report", () => {
  const failing = result({
    axe: [
      scan({ violations: [contrast] }),
      scan({ viewport: "mobile", violations: [{ ...contrast, elements: ["main > p", "a`b"] }] }),
      scan({ target: "editor", violations: [contrast] }),
    ],
  });

  it("starts with the marker CI uses to find its comment", () => expect(renderMarkdown(result()).startsWith(COMMENT_MARKER)).toBe(true));
  it("shows gates and rounded Lighthouse values", () => {
    const md = renderMarkdown(result());
    expect(md).toContain("✅ All gates met.");
    expect(md).toContain("| Lighthouse accessibility, /lumiprex | 100 | ≥ 95 | ✅ |");
    expect(md).toContain("| `/lumiprex` | 98 | 2.3 s | 0.000 | 20 ms |");
    expect(md).not.toContain("axe violations**");
  });
  it("groups a rule per page across scans, with unique elements", () => {
    const groups = groupIssues(failing.axe, "violations");
    expect(groups.map((g) => [g.target, g.where, g.elements])).toEqual([
      ["home", ["desktop light", "mobile light"], ["main > p", "a`b"]],
      ["editor", ["desktop light"], ["main > p"]],
    ]);
  });
  it("names the page, rule and element of a violation", () => {
    const md = renderMarkdown(failing);
    expect(md).toContain("❌ A gate was missed.");
    expect(md).toContain("**home**: [color-contrast](https://example.com/rule) (serious)");
    expect(md).toContain("`a'b`");
    expect(renderConsole(failing)).toContain("MISS axe WCAG A/AA violations: 3 in 3 scans");
  });
  it("shortens long element lists", () => {
    const many = { ...contrast, elements: Array.from({ length: 8 }, (_, i) => `#e${i}`) };
    expect(renderMarkdown(result({ axe: [scan({ needsReview: [many] })] }))).toContain("and 3 more");
  });
});

it("covers the 16 scans of the spec", () => {
  expect(AXE_TARGETS.length * VIEWPORTS.length * COLOR_SCHEMES.length).toBe(16);
});

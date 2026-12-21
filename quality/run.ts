/**
 * `npm run quality`: axe and Lighthouse against a local production server
 * (SPEC §7 Day 4 item 1). Builds the app first.
 *
 * Exit codes: 0 gates met, 1 a gate missed, 2 infrastructure error.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import axe from "axe-core";
import { chromium, type Browser } from "playwright-core";
import { renderConsole, renderMarkdown } from "./report";
import { exitCode, medianValues, type AxeIssue, type AxeScan, type LighthousePage, type LighthouseValues, type QualityResult } from "./score";
import { AXE_TAGS, AXE_TARGETS, COLOR_SCHEMES, LIGHTHOUSE_PATHS, LIGHTHOUSE_RUNS, VIEWPORTS, type AxeTarget } from "./targets";

const ROOT = path.resolve(__dirname, "..");
const RESULTS_DIR = path.join(ROOT, "quality", "results");
const NEXT_BIN = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
const SERVER_START_MS = 30_000;
const AXE_CONCURRENCY = 4;

function gitSha(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

/** Builds here, not in the npm script, so that a failed build exits 2 and not 1 (a missed gate). */
function build(): void {
  try {
    execFileSync(process.execPath, [NEXT_BIN, "build"], { cwd: ROOT, stdio: "inherit" });
  } catch {
    throw new Error("next build failed; nothing was measured.");
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (address && typeof address === "object" ? resolve(address.port) : reject(new Error("No free port"))));
    });
  });
}

/**
 * Starts the production server without the secrets that could spend credits
 * or publish. Blank values win over `.env.local`, which only fills unset ones.
 */
async function startServer(port: number, editorAuth: string): Promise<ChildProcess> {
  const server = spawn(process.execPath, [NEXT_BIN, "start", "--port", String(port)], {
    cwd: ROOT,
    env: { ...process.env, ANTHROPIC_API_KEY: "", CONTENTFUL_MANAGEMENT_TOKEN: "", EDITOR_BASIC_AUTH: editorAuth },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const deadline = Date.now() + SERVER_START_MS;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`next start exited with code ${server.exitCode}.`);
    try {
      await fetch(`http://localhost:${port}/`);
      return server;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  server.kill();
  throw new Error(`The server did not answer within ${SERVER_START_MS / 1000} s.`);
}

const toIssue = (r: axe.Result): AxeIssue => ({
  rule: r.id,
  impact: r.impact ?? "unknown",
  help: r.help,
  helpUrl: r.helpUrl,
  elements: r.nodes.map((n) => n.target.join(" ")),
});

async function scan(
  browser: Browser,
  origin: string,
  credentials: { username: string; password: string },
  target: AxeTarget,
  viewport: (typeof VIEWPORTS)[number],
  colorScheme: (typeof COLOR_SCHEMES)[number],
): Promise<AxeScan> {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    colorScheme,
    reducedMotion: "reduce",
    httpCredentials: { ...credentials, origin },
  });
  try {
    const page = await context.newPage();
    const response = await page.goto(origin + target.path);
    if (response?.status() !== 200) throw new Error(`${target.path} answered HTTP ${response?.status() ?? "nothing"}.`);
    await page.locator(target.ready).first().waitFor();
    if (target.action) {
      await page.getByRole("button", { name: target.action.button }).click();
      await page.getByText(target.action.doneText).first().waitFor({ state: "attached" });
    }
    await page.evaluate(axe.source);
    const results = await page.evaluate(
      (tags) => (window as unknown as { axe: typeof axe }).axe.run(document, { runOnly: { type: "tag", values: tags } }),
      AXE_TAGS,
    );
    return {
      target: target.id,
      viewport: viewport.name,
      colorScheme,
      violations: results.violations.map(toIssue),
      needsReview: results.incomplete.map(toIssue),
    };
  } finally {
    await context.close();
  }
}

async function runLighthouse(url: string, port: number): Promise<LighthouseValues> {
  const { default: lighthouse } = await import("lighthouse"); // ESM only
  const run = await lighthouse(url, { port, output: "json", logLevel: "error", onlyCategories: ["performance", "accessibility"] });
  if (!run) throw new Error(`Lighthouse returned no result for ${url}.`);
  const { lhr } = run;
  if (lhr.runtimeError) throw new Error(`Lighthouse failed on ${url}: ${lhr.runtimeError.message}`);

  // A missing value would otherwise turn into a misleading 0 or NaN.
  const need = (value: number | null | undefined, name: string): number => {
    if (typeof value !== "number") throw new Error(`Lighthouse gave no ${name} for ${url}.`);
    return value;
  };
  return {
    performance: need(lhr.categories.performance?.score, "performance score"),
    accessibility: need(lhr.categories.accessibility?.score, "accessibility score"),
    lcp: need(lhr.audits["largest-contentful-paint"]?.numericValue, "LCP"),
    cls: need(lhr.audits["cumulative-layout-shift"]?.numericValue, "CLS"),
    tbt: need(lhr.audits["total-blocking-time"]?.numericValue, "total blocking time"),
  };
}

async function main(): Promise<number> {
  // A failed run must not leave an older result behind for CI to post.
  rmSync(RESULTS_DIR, { recursive: true, force: true });

  build();

  const startedAt = new Date().toISOString();
  const credentials = { username: "quality", password: randomBytes(16).toString("hex") };
  const port = await freePort();
  const debugPort = await freePort();
  const origin = `http://localhost:${port}`;

  let server: ChildProcess | undefined;
  let browser: Browser | undefined;
  try {
    server = await startServer(port, `${credentials.username}:${credentials.password}`);
    // The installed Google Chrome; the debugging port lets Lighthouse share it.
    browser = await chromium.launch({ channel: "chrome", args: [`--remote-debugging-port=${debugPort}`] });

    // axe results do not depend on timing, so scans can overlap. Lighthouse waits until they are done.
    const jobs = AXE_TARGETS.flatMap((target) =>
      VIEWPORTS.flatMap((viewport) => COLOR_SCHEMES.map((colorScheme) => ({ target, viewport, colorScheme }))),
    );
    const scans: AxeScan[] = [];
    for (let i = 0; i < jobs.length; i += AXE_CONCURRENCY) {
      const batch = jobs.slice(i, i + AXE_CONCURRENCY);
      const chrome = browser;
      scans.push(...(await Promise.all(batch.map((j) => scan(chrome, origin, credentials, j.target, j.viewport, j.colorScheme)))));
    }
    console.log(`  axe: ${scans.length} scans`);

    const pages: LighthousePage[] = [];
    for (const pagePath of LIGHTHOUSE_PATHS) {
      const runs: LighthouseValues[] = [];
      // One at a time: parallel runs would slow each other down.
      for (let i = 0; i < LIGHTHOUSE_RUNS; i++) runs.push(await runLighthouse(origin + pagePath, debugPort));
      pages.push({ path: pagePath, runs, median: medianValues(runs) });
      console.log(`  lighthouse: ${pagePath}`);
    }

    const result: QualityResult = { version: 1, sha: gitSha(), startedAt, axe: scans, lighthouse: pages };
    const code = exitCode(result);
    console.log(`\n${renderConsole(result)}`);
    mkdirSync(RESULTS_DIR, { recursive: true });
    writeFileSync(path.join(RESULTS_DIR, "latest.json"), JSON.stringify(result, null, 2) + "\n");
    writeFileSync(path.join(RESULTS_DIR, "latest.md"), renderMarkdown(result));
    return code;
  } finally {
    await browser?.close();
    server?.kill();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? `${error.name}: ${error.message}` : "Unknown error");
    process.exit(2);
  },
);

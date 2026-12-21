/**
 * `npm run eval`: runs every eval case against the production code paths
 * (generateDraft, checkDraft) and scores them (SPEC §7 Day 3 item 3).
 *
 *   npm run eval                          full run; writes evals/results/latest.{json,md}
 *   npm run eval -- --case <id>           one case, partial metrics, writes nothing
 *   npm run eval -- --main <result.json>  compare against a main run in latest.md (CI)
 *
 * Exit codes: 0 thresholds met, 1 a threshold missed, 2 infrastructure error.
 * Run with `--conditions=react-server` (see package.json) so the
 * server-only modules load outside Next.js.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { renderConsole, renderMarkdown } from "./report";
import { EvalCasesSchema, type BriefCase, type DraftCase, type EvalCase } from "./schema";
import { computeMetrics, exitCode, scoreCase, type CaseRun, type EvalResult, type Usage } from "./score";

const ROOT = path.resolve(__dirname, "..");
const RESULTS_DIR = path.join(ROOT, "evals", "results");
const CONCURRENCY = 4;
/** One retry for API errors (SPEC §7 Day 3 item 3); none for bad output. */
const MAX_RETRIES = 1;

function parseArgs(argv: string[]): { caseId?: string; mainPath?: string } {
  const out: { caseId?: string; mainPath?: string } = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    if ((flag === "--case" || flag === "--main") && value && !value.startsWith("--")) {
      if (flag === "--case") out.caseId = value;
      else out.mainPath = value;
      i++;
    } else {
      throw new Error(`Unknown or incomplete argument: ${flag}. Use --case <id> or --main <file>.`);
    }
  }
  return out;
}

function gitSha(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function readMainResult(file: string | undefined): EvalResult | null {
  if (!file || !existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<EvalResult>;
    return parsed.version === 1 && parsed.metrics && Array.isArray(parsed.cases) ? (parsed as EvalResult) : null;
  } catch {
    return null;
  }
}

/** Runs `fn` over `items` with at most `limit` in flight, keeping order. */
async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function main(): Promise<number> {
  const envFile = path.join(ROOT, ".env.local");
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const { caseId, mainPath } = parseArgs(process.argv.slice(2));
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY is not set (.env.local locally, a repository secret in CI). No cases were run.");
    return 2;
  }

  // Server-only modules: imported after the env is loaded.
  const { checkDraft } = await import("../lib/compliance/check");
  const { getClaimsLibrary } = await import("../lib/compliance/library");
  const { generateDraft } = await import("../lib/generate/draft");
  const { GENERATION_MODEL_ID, JUDGE_MODEL_ID, REVIEW_MODEL_ID, describeModelError } = await import("../lib/generate/model");
  const { judgeCase } = await import("./judge");

  const all = EvalCasesSchema.parse(JSON.parse(readFileSync(path.join(ROOT, "evals", "cases.json"), "utf8"))).cases;
  const cases = caseId ? all.filter((c) => c.id === caseId) : all;
  if (cases.length === 0) {
    console.error(`No case with id "${caseId}". Ids: ${all.map((c) => c.id).join(", ")}`);
    return 2;
  }

  const library = getClaimsLibrary();
  const usage: Usage[] = [];
  const onUsage = (u: Usage) => usage.push(u);
  const startedAt = new Date().toISOString();

  const runDraftCase = async (c: DraftCase): Promise<CaseRun> => {
    const checked = await checkDraft(c.draft, { onUsage, maxRetries: MAX_RETRIES });
    return checked.ok ? { type: "draft", findings: checked.findings } : { type: "error", message: `checkDraft refused the case draft: ${checked.error}` };
  };

  const runBriefCase = async (c: BriefCase): Promise<CaseRun> => {
    let generation;
    try {
      generation = await generateDraft(c.brief, { maxRetries: MAX_RETRIES });
    } catch (error) {
      return { type: "error", message: `generation failed: ${describeModelError(error)}` };
    }
    onUsage(generation.usage);
    if (!generation.ok) return { type: "brief", generation, findings: null, judge: null };

    const [checked, judge] = await Promise.all([
      checkDraft(generation.draft, { onUsage, maxRetries: MAX_RETRIES }),
      judgeCase(c, generation.draft, library, onUsage),
    ]);
    if (!checked.ok) return { type: "error", message: `checkDraft refused a schema-valid draft: ${checked.error}` };
    return { type: "brief", generation, findings: checked.findings, judge };
  };

  console.log(`Running ${cases.length} case${cases.length === 1 ? "" : "s"} (concurrency ${CONCURRENCY})…`);
  const runs = await mapLimit(cases, CONCURRENCY, async (c: EvalCase) => {
    const started = Date.now();
    const run = c.type === "draft" ? await runDraftCase(c) : await runBriefCase(c);
    console.log(`  done ${c.id} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
    return run;
  });

  const scores = cases.map((c, i) => scoreCase(c, runs[i], library));
  const result: EvalResult = {
    version: 1,
    sha: gitSha(),
    startedAt,
    models: { generation: GENERATION_MODEL_ID, review: REVIEW_MODEL_ID, judge: JUDGE_MODEL_ID },
    partial: Boolean(caseId),
    cases: scores,
    metrics: computeMetrics(scores),
    usage,
  };

  console.log("");
  console.log(renderConsole(result));

  if (!result.partial) {
    mkdirSync(RESULTS_DIR, { recursive: true });
    // Raw generated drafts are kept next to the scores for debugging, not in the PR comment.
    const drafts = Object.fromEntries(
      cases.flatMap((c, i) => {
        const run = runs[i];
        return run.type === "brief" ? [[c.id, run.generation.ok ? run.generation.draft : { problems: run.generation.problems, text: run.generation.text }]] : [];
      }),
    );
    writeFileSync(path.join(RESULTS_DIR, "latest.json"), JSON.stringify(result, null, 2) + "\n");
    writeFileSync(path.join(RESULTS_DIR, "latest-drafts.json"), JSON.stringify(drafts, null, 2) + "\n");
    writeFileSync(path.join(RESULTS_DIR, "latest.md"), renderMarkdown(result, readMainResult(mainPath)));
    console.log(`\nWrote ${path.relative(ROOT, RESULTS_DIR)}/latest.json, latest-drafts.json, latest.md`);
  }
  return exitCode(result);
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? `${error.name}: ${error.message}` : "Unknown error");
    process.exit(2);
  },
);

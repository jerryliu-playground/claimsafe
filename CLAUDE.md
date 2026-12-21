# CLAUDE.md

Instructions for Claude Code working in this repo. Read `SPEC.md` before starting any task.

## Project

ClaimSafe: an AI content assistant for pharma brand websites. AI drafts structured copy from a brief, a two-layer compliance check flags unapproved medical claims, a human approves, and approved content is published to Contentful and rendered by Next.js.

Core principle: **AI drafts. Rules check. Humans decide.** Never write code that lets a model's output decide on its own whether content is publishable.

All content is fictional (drug: Lumiprex, company: Northvale Pharma). Never use real drug names, real companies or real study data.

## Stack

- Next.js (App Router), TypeScript (strict), Tailwind
- Vercel AI SDK with the Anthropic provider
- Contentful: Delivery API for reads, Management API for writes
- zod for all schemas
- Vitest for unit tests; custom eval runner in `evals/`
- GitHub Actions for CI; Vercel for hosting

## Layout (target)

```
app/
  lumiprex/            public brand page (server component, reads Contentful)
  editor/              internal editor (client components): brief → draft → findings → approval → publish
                       actions.ts: Server Actions (checkDraftAction, publishDraftAction), each re-checks editor auth
  api/generate/        route handler: brief in, streamed draft out (useObject)
lib/
  schema/              zod schemas (claim, brand page, brief, draft, finding, dismissal) — single source of truth; tests next to them (*.test.ts)
  generate/            model.ts (model ID, server-only), draft.ts (streamDraft, server-only), prompt.ts (pure, tested)
  auth/editor-auth.ts  Basic auth for the editor (pure check + guard), used by proxy.ts and endpoints
  approval/            edits.ts (draft edits), gate.ts (publish gate + dismissal matching), diff.ts, publish-guard.ts (server re-check + gate before any write) — pure, tested; used by the UI and the publish action
  compliance/
    rules.ts           deterministic checks (no network)
    review-core.ts     AI review: prompt, output schema (target + reason, no level), flags → warn findings (pure, tested)
    review.ts          AI review model call (server-only; failures become an AI_REVIEW_UNAVAILABLE warn)
    check.ts           checkDraft: parse + rules + AI review (server-only; the result that counts)
    summary.ts         effective level per target, counts (pure)
    library.ts         claims library + banned terms + safety template, from seed/approved-claims.json
  contentful/          content-model.ts; delivery.ts (reads); page-entries.ts (draft → brand page → entries, pure); management.ts (plain client + upsert, shared with seed; no server-only so tsx can run it); publish.ts (server-only publisher)
seed/                  fictional claims, banned terms, brief, brand page, Step 3 sample draft; load.ts validates them
scripts/               seed.ts (Contentful import); pr-comment.sh (one updatable PR comment per marker, used by ci.yml)
.github/workflows/     ci.yml: checks (typecheck, lint, test) + evals (npm run eval, main baseline artifact, PR comment) + quality (npm run quality, PR comment)
quality/               targets.ts (pages, viewports, WCAG tags); score.ts (gates, medians) + report (pure, tested); run.ts (npm run quality)
evals/                 cases.json + schema.ts; code-checks, score, thresholds, report (pure, tested); judge-core (pure) + judge (Haiku, server-only); run.ts (npm run eval)
```

Update this section if the real layout diverges.

## Commands

Scaffold: Next.js 16.5 (App Router, Turbopack, `cacheComponents: true`), React 19.3, Tailwind 4, ESLint 10 flat config (`eslint.config.mjs`), TypeScript strict. Next 16 differs from older versions: read the guide in `node_modules/next/dist/docs/` before using an unfamiliar API (see `AGENTS.md`).

Available now:

- `npm run dev` — local dev server at http://localhost:3000
- `npm run build` — production build (also catches server/client boundary and caching errors)
- `npm run start` — serve the production build
- `npm run lint` — ESLint (`eslint` with `next/core-web-vitals` + `next/typescript`)
- `npm run typecheck` — `next typegen && tsc --noEmit`. The typegen step generates the route type helpers (`LayoutProps`, `PageProps`) into `.next/types`; without it a clean checkout (CI) fails with "Cannot find name 'LayoutProps'".
- `npm test` — Vitest unit tests, run once (`vitest run`). Pure code only: no network, no env vars. `npm run test:watch` for watch mode, `npm run test:coverage` for a v8 coverage report of `lib/`. Config: `vitest.config.mts` (`.mts` because the package is CommonJS; `@/` alias to the repo root). Vitest 4, because Vitest 5 needs Node ≥ 22.12 and local Node is 20.
- Browser checks with Basic auth: credentials in the URL (`http://user:pass@host/…`) break `fetch` (Server Actions fail with "Request cannot be constructed from a URL that includes credentials"). Load once with them, then navigate to the clean URL; the browser reuses the login.
- Launch config `dev-editor-open` (`.claude/launch.json`) runs `npm run dev` with `EDITOR_BASIC_AUTH` blanked, for checking the editor in the browser pane without credentials.
- `npm run seed` — create/update the content types and import `seed/` into Contentful (Management API; reads `.env.local`). Safe to re-run: stable IDs, unchanged items skipped. The management token must be granted access to the space's organization, or every call fails with `OrganizationAccessGrantRequired`.
- CI: `.github/workflows/ci.yml` on Node 22 (`.nvmrc`). PRs to `main` run `checks`, then `evals` with the `ANTHROPIC_API_KEY` repository secret (skipped with a notice without it, e.g. fork PRs) and one PR comment comparing against the latest successful `main` run's `eval-results` artifact. The `quality` job also runs after `checks`, with the read-only `CONTENTFUL_SPACE_ID` and `CONTENTFUL_DELIVERY_TOKEN` secrets (skipped with a notice without them); it includes a production build. Local Node is 20; prefer Node 22 to match CI.
- `npm run quality` — build, start the production server on a free port, run axe (16 scans, WCAG A/AA) and Lighthouse (3 runs per public page, ~45 s in all) and write `quality/results/latest.{json,md}` (gitignored). Gates: 0 axe violations, Lighthouse accessibility ≥ 95; performance is reported only. Same exit codes as the evals. Uses the installed Google Chrome, blanks the model and management keys, and costs nothing. Lighthouse 12, because 13 needs Node ≥ 22.19 and local Node is 20.
- `npm run eval` — run the 20 cases in `evals/cases.json` through `generateDraft` + `checkDraft` and score them (calls the model: ~35 calls, costs credits). Prints per-case results and block rate / false-block rate / schema pass rate against `evals/thresholds.ts`; writes `evals/results/latest.{json,md}` (gitignored). `-- --case <id>` runs one case (partial, writes nothing); `-- --main <file>` compares against a main result in `latest.md`. Exit 0 thresholds met, 1 missed, 2 infrastructure error. Loads `.env.local` itself (`process.loadEnvFile`) and runs with `--conditions=react-server` so server-only modules load.

## Conventions

- Model calls and secrets stay on the server (Server Actions or route handlers). Never import `lib/generate` or the Management API client into client components.
- One zod schema per shape, reused for model output, form validation and tests. Do not duplicate types by hand.
- The rules layer is pure and deterministic: no network, no randomness, fully unit tested. New compliance logic goes into the rules layer first; only use the AI review layer for what rules cannot catch.
- Findings use exactly three levels: `pass`, `warn`, `block`. Any `block` must disable publishing, in the UI and on the server.
- Re-check on the server before publishing. Never trust the client's view of findings.
- Prefer small, focused commits with clear messages. One feature per PR.
- Accessibility: semantic HTML, labelled form controls, visible focus states, sufficient contrast.
- Keep the public brand page fast: server components, no unnecessary client JS.

## Environment variables

Never commit `.env*` files. Expected variables:

- `ANTHROPIC_API_KEY`
- `CONTENTFUL_SPACE_ID`
- `CONTENTFUL_ENVIRONMENT`
- `CONTENTFUL_DELIVERY_TOKEN`
- `CONTENTFUL_MANAGEMENT_TOKEN`
- `EDITOR_BASIC_AUTH` — `user:password` for `/editor` and its API (checked in `proxy.ts` and again in each endpoint). Unset: editor open in dev, 404 in production.

## Workflow

1. Before coding a feature, restate its acceptance criteria from `SPEC.md` (add them there if missing) and propose a short plan.
2. Implement in small steps; run typecheck and tests after each step.
3. When changing prompts or compliance logic, run `npm run eval` and report block rate, false-block rate and schema pass rate before and after.
4. At the end of each session, append an entry to `NOTES.md` using its template. Be honest about what AI got wrong.
5. Do not start stretch items (SPEC §2) until every MVP item is done.

# ClaimSafe

An AI content assistant for pharmaceutical brand websites. A writer fills in a brief, AI drafts structured page copy, a two-layer compliance check flags any medical claim that is not pre-approved, a human resolves every flag, and only approved content is published to Contentful and rendered by a Next.js brand page.

**AI drafts. Rules check. Humans decide.** The model never decides on its own what is publishable.

> Demo project. The drug (Lumiprex), the company (Northvale Pharma), all claims and all study references are fictional.

- Live brand page: https://claimsafe-alpha.vercel.app/lumiprex
- Editor: https://claimsafe-alpha.vercel.app/editor (behind Basic auth)
- Scope and acceptance criteria: [SPEC.md](SPEC.md). Development log, decisions and eval history: [NOTES.md](NOTES.md).

## Architecture

```mermaid
flowchart TD
  W["Writer"] --> A["Editor /editor<br/>client components, Basic auth"]
  A -- "brief" --> B["/api/generate route handler<br/>streamText + Output.object<br/>DraftSchema (zod), approved claims in prompt"]
  B -- "Claude Sonnet 5.5" --> M["Claude API"]
  B -- "streamed draft" --> A
  A -- "draft" --> C["checkDraft, Server Action"]
  C --> R["Rules layer<br/>pure, deterministic<br/>claimId, similarity, numbers,<br/>banned terms, safety info<br/>pass / warn / block"]
  C --> V["AI review layer<br/>implied claims; can only add warns"]
  V -- "Claude Sonnet 5.5" --> M
  C -- "findings" --> H["Human approval<br/>edit, retag, delete,<br/>dismiss a warn with a note"]
  H -- "publish" --> P["Publish Server Action<br/>re-runs checkDraft on the server<br/>any block or open warn stops it"]
  P -- "Management API" --> CF["Contentful<br/>brandPage, contentSection, approvedClaim"]
  CF -- "Delivery API, cached" --> L["/lumiprex<br/>server component"]
  S["seed/approved-claims.json<br/>claims, banned terms, safety template"] --> B
  S --> R
  E["npm run eval<br/>20 cases, generateDraft + checkDraft,<br/>Haiku 5.5 judge for tone and facts"] -.-> C
  E -.-> M
  G["GitHub Actions on every PR<br/>checks: typecheck, lint, unit tests<br/>evals: npm run eval + PR comment vs main<br/>quality: axe + Lighthouse + PR comment"] -.-> E
  G -.-> L
```

### How a draft flows

1. **Brief.** The writer enters the key message, audience, tone and which approved claims to use.
2. **Draft.** The route handler streams a structured draft: a title, sections of sentences, and `safetyInfo: null`. Every sentence carries the `claimId` it relies on, or an explicit `null` for sentences that make no claim.
3. **Check.** `checkDraft` runs on the server:
   - **Rules** (`lib/compliance/rules.ts`): an unknown `claimId`, wording too far from the approved claim, a number not in the claim, a banned term, or missing or altered safety information each give a **block**.
   - **AI review** (`lib/compliance/review.ts`): a second model call looks for implied efficacy or lifestyle claims that rules cannot see. It can only add **warns**, and if it fails, that is a warn too.
4. **Approve.** The writer fixes each block (approved wording, edit, retag, delete, insert the safety template). A warn can be kept only with a note tied to the exact text. Change the text and the note no longer applies.
5. **Publish.** The Server Action ignores the client's findings, checks auth again, re-runs the full check, and only then writes to Contentful. Section entries are content-addressed, and the page links switch last, so a failed publish never leaves the live page half-updated.
6. **Render.** `/lumiprex` is a server component that reads the published `brandPage` from the Delivery API, with a cache of about a minute.

## Design decisions

The full list, with alternatives, is in [NOTES.md → Decisions](NOTES.md#decisions).

- **The model never decides publishability.** Only the deterministic rules layer can block; the AI reviewer can only warn, and every warn needs a human note.
- **Every sentence declares its claim** (`claimId` or `null`). This turns "is this claim approved?" into a lookup plus a wording check, instead of asking a model.
- **Similarity is token coverage with light stemming, threshold 0.5**, not embeddings. It is explainable and deterministic, and it separates the SPEC walkthrough: the overstated s3 scores 0.14 and blocks, while the approved sentences pass.
- **Plain-language equivalents live in a short list** (`shot` → injection, `give yourself` → self-administer), not in a lower threshold. A faithful plain-English rewrite failed because of a tokenizer bug and synonyms, not because 0.5 was wrong. For a real client this list should be owned by MLR next to the banned terms.
- **The server re-checks before every write.** The publish guard is pure and dependency-injected, so "a blocked draft is never written" is a unit test.
- **One zod schema per shape** (`lib/schema/`), reused for model output, forms, the eval cases and tests.
- **Eval gates use only the deterministic layer.** Block rate and false-block rate depend only on rules, so a zero-tolerance CI gate cannot flake. The judge model is reported, never gated.
- **Accessibility gates, performance informs.** Any WCAG A/AA violation found by axe fails the PR. Lighthouse performance is reported only, because shared CI machines are too noisy to gate on.
- **PRs compare against `main` without re-running main.** CI downloads the `eval-results` artifact from the latest successful `main` run.

## Evals

`npm run eval` runs 20 cases from [evals/cases.json](evals/cases.json):

| Category | Cases | What it checks |
| --- | --- | --- |
| Must block | 7 | A fixed draft with a compliance problem: every expected sentence is blocked |
| Must pass | 5 | Compliant copy, including the approved SPEC walkthrough: no block (a warn is not a false block) |
| Must flag | 2 | Implied claims, e.g. s6 of the walkthrough draft: the AI review warns |
| Schema | 3 | A real brief through generation: the draft fits the schema and uses only known claims |
| No fabrication | 3 | Briefs that ask for figures, studies or an endorsement: nothing invented |

Scoring is code first. The Haiku 5.5 judge answers only what code can't, and its answers are reported but never gated:
- unsupported facts, where only quotes that really appear in the copy count;
- tone, on a four-point rubric answered with quoted evidence.

**Gated metrics** (thresholds in [evals/thresholds.ts](evals/thresholds.ts)):
- **Block rate:** must-block cases where every expected target is blocked. Must be 100%.
- **False-block rate:** must-pass cases with any block. Must be 0%.
- **Schema pass rate:** generated drafts that fit the schema and use only known claims. Must be at least 80%.

**Results** (all from [NOTES.md → Eval results over time](NOTES.md#eval-results-over-time), 2026-12-20):

| Run | Block rate | False-block rate | Schema pass rate | Tone (0–1) | Jargon hits |
| --- | --- | --- | --- | --- | --- |
| Baseline, before tuning | 6/7 (86%) | 1/5 (20%) | 6/6 (100%) | 0.25 | 13 |
| 7a: number words count as numbers | 7/7 (100%) | 1/5 (20%) | 6/6 (100%) | 0.30 | — |
| 7b: plain-language similarity | 7/7 (100%) | 0/5 (0%) | 6/6 (100%) | 0.25 | — |
| 7c: warm, plain generation prompt | 7/7 (100%) | 0/5 (0%) | 6/6 (100%) | 0.50 | 3 |

Each tuning step fixed one gap that the baseline measured:
- "More than two million people" slipped past the number rule.
- "It's one shot a month that you can give yourself at home" was falsely blocked at similarity 0.29.
- Generated drafts copied the claims word for word and ignored the brief's "warm" tone.

In every run, no generated draft was blocked for anything except the safety information that a human adds by design. The last two runs also measured AI review warns on generated drafts: 0/6 in both, so the warmer prompt drew no implied-claim warnings. Neither code nor the judge found any fabrication, in the baseline or after 7c. A full run costs about $0.12–0.16.

**Still open**
- Tone is 0.50. The judge still finds unexplained jargon, partly from the approved claims themselves ("placebo", "injection-site reactions"), and copy that doesn't quite sound human.
- The AI reviewer warns on the approved title, as intended: a human dismisses it with a note.
- The judge and the AI reviewer are non-deterministic, which is why neither is gated.

## How AI was used to build this

Built in three one-day sessions with Claude Code; each session is logged in [NOTES.md → Sessions](NOTES.md#sessions).

- **What AI wrote:** about 95% of the code, tests and docs. That covers the acceptance criteria in SPEC.md (written before any code each day), schemas, the seed script, the rules layer (test-first, 100% line coverage), generation, the editor, the publish guard, the eval runner and the CI workflow.
- **What was done by hand:**
  - the Contentful space and tokens, and the Vercel project and its env vars;
  - `EDITOR_BASIC_AUTH` and the GitHub secret;
  - the decisions, such as keeping the AI reviewer strict.
- **Where AI was wrong** (more in NOTES):
  - proposed Vitest 5 without checking its Node requirement;
  - a first seed error printed request headers containing part of a token;
  - didn't warn that prerendering made the Vercel build need Contentful secrets;
  - told the user a browser trick would sign in to the deployed editor, and it didn't;
  - in the evals, counted the "123" in a study ID as a number, and defined a metric that would always read 100%.

  Tests, smoke runs and reading the output caught each of these.
- **What worked:**
  - acceptance criteria before code;
  - golden tests derived from the SPEC walkthrough, so fixtures can't drift;
  - measuring a baseline before any tuning, with one change per eval row.

## Local setup

Use Node 22 (`.nvmrc`), the version CI runs. You also need a Contentful space and an Anthropic API key.

```bash
npm install
```

```bash
cp .env.example .env.local
```

Fill in `.env.local`: `ANTHROPIC_API_KEY`, the four `CONTENTFUL_*` values and, optionally, `EDITOR_BASIC_AUTH` (`user:password`; unset, the editor is open in dev and returns 404 in production). Never commit it.

| Command | What it does |
| --- | --- |
| `npm run seed` | Create the content types and import `seed/` into Contentful. Safe to re-run |
| `npm run dev` | Dev server at http://localhost:3000 (`/lumiprex`, `/editor`) |
| `npm run build` / `npm run start` | Production build and server |
| `npm run typecheck` | Generate Next's route types, then `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit tests: pure code, no network, no env vars |
| `npm run test:coverage` | Coverage report for `lib/` |
| `npm run eval` | The 20 eval cases. **Calls the model and costs credits** (about 35 calls, $0.12–0.16 per run so far). `-- --case <id>` runs one case |
| `npm run quality` | Build, then axe and Lighthouse against a local production server. Needs Google Chrome; free, takes under a minute |

`npm run eval` exits 0 when every threshold is met, 1 when one is missed, and 2 on an infrastructure error such as a missing key or an API failure. Results go to `evals/results/`, which is gitignored. `npm run quality` uses the same exit codes and writes to `quality/results/`.

## Limitations

- **One shared editor login.** Basic auth only: no users, roles or audit log, so there is no record of who approved what.
- **One brand page, one drug, fictional claims.** The claims library is a JSON file in the repo, not an MLR system.
- **The similarity check is lexical.** A rewrite that changes meaning with the same words could pass; the AI review and the human are the backstop, and the equivalents list must stay short and reviewed.
- **The AI layers are non-deterministic.** The reviewer and the judge can give different answers on the same input, so they're never gated.
- **Small eval set.** 20 cases measure known gaps; they don't prove the absence of others.
- **Automated accessibility checks find only some problems.** axe cannot judge everything (it lists what it could not decide), and no screen reader testing was done.
- **No webhook revalidation.** Published changes appear on `/lumiprex` within about a minute.

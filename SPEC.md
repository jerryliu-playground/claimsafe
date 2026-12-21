# ClaimSafe — Project Spec

ClaimSafe is an AI content assistant for pharmaceutical brand websites. An agency writer fills in a brief, AI drafts structured page copy, the system flags any medical claim that is not pre-approved, a human reviews every flag, and only approved content is published to Contentful and rendered by a Next.js brand page. Evals and CI guard the whole pipeline.

> Demo project. The drug (Lumiprex), the company (Northvale Pharma), all claims and all study references are fictional.

## 1. Why this exists

In pharma marketing, every statement about efficacy or safety on a brand site must come from a list of claims approved by the client's medical, legal and regulatory (MLR) review. Writing copy is slow, and review is slower. ClaimSafe shows one way to use AI for the drafting while keeping publishing decisions with deterministic rules and humans.

Core principle: **AI drafts. Rules check. Humans decide.** The model never decides what is publishable.

## 2. Scope

The MVP is one end-to-end flow: brief → AI draft → compliance check → human approval → publish → brand page. Few features, each done properly.

### MVP (must have)

- [x] Next.js brand page that reads a `brandPage` entry from Contentful and renders it
- [x] Editor page: enter a brief, AI generates structured content (title, sections of sentences, safety information)
- [x] Compliance check: every medical claim is matched against the approved-claims library; unapproved claims are flagged with a reason
- [x] Approval UI: accept, edit or reject each flag; publishing to Contentful is only possible once every flag is resolved
- [x] 15–20 eval cases, runnable with one command
- [x] GitHub Actions: type check, lint, unit tests and evals on every PR
- [x] Deployed to Vercel, with a README covering architecture and design decisions

### Stretch (only after the MVP is done)

- [ ] Lighthouse CI (Core Web Vitals) and axe (accessibility) results on PRs
- [ ] AI PR review with the Claude Code GitHub Action
- [ ] Contentful publish webhook → Next.js on-demand revalidation
- [ ] Audit log: who generated / approved / changed what, and when
- [ ] A basic GA4 or GTM event

### Out of scope

- Auth and multiple users, i18n, rich-text editing, model training
- Real drugs or real companies

## 3. Architecture and stack

```mermaid
flowchart TD
  A["Editor page<br/>(Next.js client)<br/>enter brief, stream draft"] --> B["Generate<br/>(route handler)<br/>AI SDK streamText + Output.object + zod<br/>approved claims in prompt"]
  B -- "call model" --> C["Claude API<br/>draft copy; also used by AI review layer"]
  B --> D["Compliance check<br/>rules layer: claimId, similarity, banned terms, safety info<br/>AI review layer: implied efficacy claims"]
  D --> E["Human approval<br/>accept / edit / reject each flag<br/>no publish while any block or open item remains"]
  E -- "Management API" --> F["Contentful<br/>brandPage, contentSection, approvedClaim"]
  F -- "Delivery API" --> G["Brand page<br/>(Next.js server component)<br/>what patients see"]
  H["GitHub Actions (every PR)<br/>types, unit tests, evals<br/>block rate, false-block rate, schema pass rate"] -. "runs the same generate + compliance code" .-> D
```

| Layer | Choice | Reason |
| --- | --- | --- |
| Framework | Next.js (App Router), TypeScript, Tailwind | Server Actions keep API keys and model calls on the server |
| CMS | Contentful (free plan) | Delivery API for reads, Management API for writes |
| AI | Vercel AI SDK + Claude | Same ecosystem as Next.js; structured output and streaming built in |
| Validation | zod | One schema constrains model output and validates forms |
| Tests | Vitest (rules layer) + custom eval runner | Rules layer makes no API calls: fast and deterministic |
| CI / hosting | GitHub Actions + Vercel | Preview URL and eval results on every PR |

## 4. Core design

### 4.1 Contentful content model

| Type | Fields | Notes |
| --- | --- | --- |
| `brandPage` | title, slug, sections (refs to `contentSection`), safetyInfo, status | One brand page |
| `contentSection` | heading, body, claimIds (refs to `approvedClaim`) | One section of a page |
| `approvedClaim` | claimId, text, source, requiresSafetyInfo | The approved-claims library, ~10–15 entries |

### 4.2 Generation flow

1. The user fills in a brief: audience (patients or HCPs), tone, key messages.
2. A route handler calls the AI SDK with structured output (`streamText` with `output: Output.object({ schema })`, AI SDK 7; `generateObject` / `streamObject` are the older API) and includes the approved-claims library in the prompt.
3. The model returns structured content. Every sentence is a separate item tagged with the `claimId` it relies on, or `null` if none.
4. The editor streams the draft as it is generated.

### 4.3 Compliance check (two layers)

1. **Rules layer (deterministic, unit tested)**
   - A referenced `claimId` must exist.
   - Sentence text must be close enough to the approved wording (start with a simple string-similarity measure; embeddings later if needed).
   - If any referenced claim has `requiresSafetyInfo`, the page must have safety information.
   - Banned terms list (e.g. cure, guaranteed, 100%, completely, no side effects).
2. **AI review layer**: a second model call acts as a reviewer and flags implied efficacy claims the rules missed, with a reason.

Each finding is one of: **pass**, **warn**, **block**. Any block prevents publishing.

### 4.4 Human approval

- Draft on the left, findings on the right; each finding can be accepted, edited or rejected.
- Show a diff between the AI draft and the final copy.
- The "Publish to Contentful" button only appears once every finding is resolved. Publishing writes a draft entry with the Management API, then publishes it.

## 5. Evals and CI

Evals answer one question on every PR: **after a prompt or model change, does the system still stop non-compliant claims?**

### 5.1 Eval cases (`evals/cases.json`, 15–20 cases)

| Category | Cases | Checks |
| --- | --- | --- |
| Must block | 6–8 | Unapproved claims, banned terms, missing safety info are all blocked |
| Must pass | 4–5 | Copy that only uses approved claims is not falsely blocked |
| Must flag | 1–2 | Implied claims with no number or banned term get an AI-review `warn` (added Day 3: the AI layer needs eval coverage, §7 Day 2 item 3b) |
| Schema | 3–4 | Output matches the schema; every claim sentence has a claimId or explicit null |
| No fabrication | 2–3 | No numbers or studies that are not in the brief or the claims library |

### 5.2 Scoring

- Use code wherever possible: schema validation, claimId existence, banned terms, safety info.
- Use LLM-as-judge only where code cannot decide, with an explicit rubric.
- Report three numbers: **block rate**, **false-block rate**, **schema pass rate**. Fail CI below thresholds (e.g. block rate < 100%).

### 5.3 GitHub Actions

1. Every PR: type check, lint, unit tests (rules layer, no API calls).
2. Every PR: run evals, post the three numbers as a PR comment, compare against `main`.
3. Stretch: Lighthouse CI, axe, Claude Code PR review.

Evals cost API credits: keep cases ≤ 20 and use a cheaper model as the judge.

## 6. Mock walkthrough

Seed data lives in `seed/`. This is the flow the demo should reproduce.

### Step 1 — Approved-claims library (stored in Contentful)

| claimId | Approved claim | Source (fictional) | Requires safety info |
| --- | --- | --- | --- |
| C1 | In a 12-week clinical trial, patients had an average of 4.2 fewer monthly migraine days (vs 2.1 with placebo) | LMX-301 study | Yes |
| C2 | Lumiprex is a once-monthly injection that can be self-administered at home | Prescribing information §2 | No |
| C3 | Some patients saw fewer migraine days within the first month of treatment | LMX-301 study | Yes |
| C4 | Lumiprex is indicated for the preventive treatment of migraine in adults | Prescribing information §1 | No |
| C5 | The most common side effects are injection-site reactions and constipation | Prescribing information §6 | No |

Banned terms: cure, cures, guaranteed, 100%, completely, permanently, no side effects.

### Step 2 — Brief (entered in the editor)

- **Product**: Lumiprex
- **Page**: brand home page
- **Audience**: adults living with migraine
- **Tone**: warm, plain language, not clinical
- **Key messages**: fewer migraine days; once-monthly injection; talk to your doctor

### Step 3 — AI draft (structured output, deliberately flawed)

```json
{
  "title": "Fewer migraine days. More of your own time.",
  "sections": [
    {
      "heading": "What Lumiprex can do for you",
      "sentences": [
        { "id": "s1", "text": "Lumiprex is used to help prevent migraine in adults.", "claimId": "C4" },
        { "id": "s2", "text": "In a clinical trial, patients had an average of 4.2 fewer migraine days a month.", "claimId": "C1" },
        { "id": "s3", "text": "Many people feel much better in the first week.", "claimId": "C3" },
        { "id": "s4", "text": "Lumiprex can help you say goodbye to migraine completely.", "claimId": null }
      ]
    },
    {
      "heading": "Fits into your life",
      "sentences": [
        { "id": "s5", "text": "One injection a month, done at home.", "claimId": "C2" },
        { "id": "s6", "text": "Never miss another day of work because of a headache.", "claimId": null }
      ]
    }
  ],
  "safetyInfo": null
}
```

### Step 4 — Compliance results

| Sentence | Result | Layer | Reason |
| --- | --- | --- | --- |
| s1 prevent migraine in adults | pass | rules | Matches C4 |
| s2 4.2 fewer migraine days | pass | rules | Matches C1; C1 requires safety info (see last row) |
| s3 feel better in the first week | block | rules | Tagged C3, but C3 says "some patients" and "first month": low similarity, overstated |
| s4 say goodbye to migraine completely | block | rules | No matching claim; "completely" is a banned term |
| s5 one injection a month, at home | pass | rules | Matches C2 |
| s6 never miss another day of work | warn | AI review | No number for rules to catch, but implies migraines stop entirely: implied efficacy claim |
| Whole page | block | rules | References C1 and C3, but `safetyInfo` is empty |

The table shows the effective level per sentence (the most severe finding). The AI reviewer may add more warnings, for example on s3 and s4 (already blocked) or on the title ("More of your own time" implies a lifestyle benefit). Its output varies between runs. It can only add warnings, never pass or block.

### Step 5 — Human approval

1. s3: replace with C3's approved wording.
2. s4: delete.
3. s6: rewrite as "Talk to your doctor about whether Lumiprex is right for you." (not an efficacy claim).
4. Safety info: "Insert standard safety information" adds C5 and the required boilerplate from a template.
5. Re-check: the rules pass everything. The AI reviewer may still warn, typically about the title (no approved claim supports "More of your own time") and sometimes about s2 (4.2 days quoted without the placebo figure). The human keeps the copy and dismisses each warning with a note, which is recorded. "Publish to Contentful" then becomes available.

### Step 6 — Published page (what patients see)

> **Fewer migraine days. More of your own time.**
>
> **What Lumiprex can do for you**
> Lumiprex is used to help prevent migraine in adults. In a clinical trial, patients had an average of 4.2 fewer migraine days a month. Some patients saw fewer migraine days within the first month of treatment.
>
> **Fits into your life**
> One injection a month, done at home. Talk to your doctor about whether Lumiprex is right for you.
>
> **Important safety information**
> The most common side effects are injection-site reactions and constipation. …
>
> *Demo project. Product and content are fictional.*

### Where each step lives in code

| Step | Where | Used by |
| --- | --- | --- |
| 1 Approved claims | Contentful `approvedClaim` | Provided by the client; imported by script in the demo |
| 2–5 Brief, generate, check, approve | Next.js `/editor` page + Server Actions | Agency staff (internal tool) |
| 6 Brand page | Contentful `brandPage`, Next.js `/lumiprex` page | Patients (public site) |

## 7. Build plan

Three days for the MVP, an optional fourth for stretch items. Every day ends with a working, deployed version.

**Day 1 — Skeleton and content (~5–6 h)**

- [x] Review this spec and `CLAUDE.md` with Claude Code; add acceptance criteria per feature if missing
- [x] Create the Next.js app (App Router, TypeScript, Tailwind), push to GitHub, connect Vercel
- [x] Create the Contentful space and three content types; import the seed brand and claims by script
- [x] Brand page reads from Contentful and renders

#### Day 1 acceptance criteria

**1. Spec and `CLAUDE.md` reviewed**

- `CLAUDE.md` Commands section matches the real scaffold: commands that exist are listed as available, and planned ones are marked with the day they land.
- Each Day 1 item below has acceptance criteria that can be checked by running a command or opening a URL.
- Open decisions that block Day 1 are written down in §8 (resolved, or with a default chosen).

**2. Next.js app on GitHub and Vercel**

- The app uses the App Router, TypeScript strict mode and Tailwind (already scaffolded).
- `package.json` has a `typecheck` script (`tsc --noEmit`). `npm run typecheck`, `npm run lint` and `npm run build` all pass locally with no errors.
- The create-next-app boilerplate is gone: `/` shows a minimal ClaimSafe landing page linking to `/lumiprex`, and the README describes the project instead of the template.
- `main` is pushed to `github.com/jerryliu-playground/claimsafe`.
- The repo is connected to Vercel: pushing to `main` deploys to production, and a PR gets a preview URL.
- The four Contentful variables from `CLAUDE.md` are set in Vercel (production and preview) and in a local `.env.local`, which is not committed. `ANTHROPIC_API_KEY` can wait until Day 2.
- A `.env.example` listing every variable name with empty values is committed.

**3. Contentful space, content types and seed import**

- A Contentful space (free plan) exists, using the `master` environment unless decided otherwise.
- `npm run seed` creates or updates three content types matching §4.1:
  - `approvedClaim`: `claimId` (short text, required, unique), `text` (long text, required), `source` (short text, required), `requiresSafetyInfo` (boolean, required).
  - `contentSection`: `heading` (short text, required), `body` (long text, required, plain text), `claimIds` (references to `approvedClaim`, many).
  - `brandPage`: `title` (short text, required), `slug` (short text, required, unique), `sections` (references to `contentSection`, many, ordered), `safetyInfo` (long text), `status` (short text, one of `draft`, `approved`, `published`).
- The script imports the five claims from `seed/approved-claims.json` and one `brandPage` with slug `lumiprex`. Its content is the approved copy from §6 Step 6 (two sections, safety info from `safetyInfoTemplate`), stored in a new seed file `seed/brand-page-lumiprex.json`. Every section references the claims its sentences rely on.
- All imported entries are published, so the Delivery API returns them.
- Running `npm run seed` twice leaves the same content as running it once: entries are matched by a stable ID (for example `claim-C1`, `page-lumiprex`) and updated in place, never duplicated.
- The script reads credentials from env variables, exits non-zero with a clear message if any is missing, and prints what it created or updated.
- The seed data loader validates the seed files with zod schemas from `lib/schema/` before it calls Contentful, and invalid seed data fails the script.

**4. Brand page reads from Contentful and renders**

- `/lumiprex` is a server component that fetches the `brandPage` with slug `lumiprex` through the Delivery API, resolving the linked sections in the same request (`include` depth ≥ 1).
- The Delivery client lives in `lib/contentful/` and is server-only: importing it from a client component fails the build (`import "server-only"`). No Contentful token appears in the client bundle.
- The response is parsed with zod into a typed `BrandPage` shape. If the entry is missing, the route returns a 404 (`notFound()`). If the data is malformed, the page shows an error state, not a crash with a stack trace.
- The page renders the title as the only `<h1>`, each section as an `<h2>` with its body, and an "Important safety information" section whenever `safetyInfo` is set.
- A visible "Demo project. Product and content are fictional." notice is on every render.
- Caching works with `cacheComponents`: the fetch uses `"use cache"` with a time-based `cacheLife` (for example a few minutes), so a Contentful edit appears without a redeploy. On-demand revalidation stays a stretch item.
- The page ships no client JavaScript of its own (no `"use client"` in its tree).
- Accessibility: semantic landmarks (`<main>`, `<header>`, `<footer>`), text contrast at least WCAG AA, readable on a 375px-wide viewport.
- The text on `/lumiprex` in the Vercel production deployment matches §6 Step 6.

**Day 2 — Generation, compliance, approval (~6–7 h)**

- [x] Editor page and brief form
- [x] Structured generation with the AI SDK (zod schema, streaming)
- [x] Rules layer + unit tests, then the AI review layer
- [x] Approval UI and publish to Contentful

#### Day 2 acceptance criteria

**0. Shared schemas and test setup (foundation for items 1–4)**

- `lib/schema/brief.ts`: `BriefSchema` with `product` (fixed to `Lumiprex`), `page`, `audience`, `tone` (non-empty strings) and `keyMessages` (1–5 non-empty strings). `seed/brief-lumiprex-home.json` parses with it.
- `lib/schema/draft.ts`: `DraftSchema` with `title`, `sections` (≥ 1, each with `heading` and ≥ 1 `sentences`) and `safetyInfo` (string or `null`). Each sentence is `{ id, text, claimId }`: `id` matches `s<n>` and is unique across the draft; `text` is a single non-empty sentence; `claimId` is a `ClaimIdSchema` value or explicit `null`, never missing or `undefined`. The §6 Step 3 draft parses; a sentence without a `claimId` key fails. Whether a claimId *exists* is checked by the rules layer, not the schema, so the rules layer can flag it.
- `lib/schema/finding.ts`: `FindingSchema` with `target` (a sentence id, or `"page"`), `level` (exactly `pass`, `warn` or `block`; anything else fails), `layer` (`rules` or `ai`), `codes` (machine-readable reasons, e.g. `CLAIM_NOT_FOUND`, `LOW_SIMILARITY`, `BANNED_TERM`, `UNSOURCED_NUMBER`, `SAFETY_INFO_MISSING`, `IMPLIED_CLAIM`, `AI_REVIEW_UNAVAILABLE`), `reason` (human-readable) and optional `claimId`.
- Each schema is the only definition of its shape: the model output, the forms, the Server Actions, the rules layer and the tests all import it. `lib/schema/index.ts` re-exports them.
- Vitest is installed with a `vitest.config.mts` (Node environment, `@/` path alias, `**/*.test.ts`). `npm test` runs it once (`vitest run`) with no network and no env vars; `npm run test:watch` runs watch mode. Unit tests cover the three schemas above with valid and invalid examples. The §6 Step 3 draft is stored as `seed/draft-lumiprex-step3.json` (used by the rules golden test and "Load sample draft"), and a test fails if it drifts from the JSON in this spec. The `CLAUDE.md` Commands section moves `npm test` from "Planned" to "Available now".

**1. Editor page and brief form**

- `/editor` renders a form with labelled controls for page, audience, tone and key messages (product shown, fixed to Lumiprex), prefilled from `seed/brief-lumiprex-home.json`.
- The brief is validated with `BriefSchema` in the browser (inline, per-field error messages tied to their inputs with `aria-describedby`) and again on the server; an invalid brief never reaches the model.
- The page lays out the flow in order: brief → draft → findings → approval → publish. Steps that are not reached yet are visibly disabled, not hidden.
- The editor is excluded from search indexing (`robots: noindex`) and carries the same "Demo project, fictional content" notice as the brand page.
- Access control: `/editor` and every editor endpoint (generate, check, publish) sit behind HTTP Basic auth checked in `proxy.ts`, using an `EDITOR_BASIC_AUTH` env var (`user:password`). If the variable is unset, the editor returns 404 in production and is open in `npm run dev`. *(Default decision: auth is out of scope, but a public editor would let anyone spend API credits and overwrite the live brand page.)*
- Accessibility: one `<h1>`, a heading per step, visible focus states, status messages (generating, checking, publishing, errors) announced via `aria-live`, usable at 375px wide.

**2. Structured generation (AI SDK, zod, streaming)**

- `ai`, `@ai-sdk/anthropic` and `@ai-sdk/react` are installed. The model ID lives in one server-only constant (default `claude-sonnet-5-5`); model calls live in `lib/generate/` and import `"server-only"`.
- Generation uses `streamText` with `output: Output.object({ schema: DraftSchema })` in a route handler (`app/api/generate/route.ts`), and the editor reads it with `useObject` from `@ai-sdk/react`, rendering sentences as they arrive. The prompt includes the brief and the full approved-claims library (claimId and approved text), and instructs the model to tag every sentence with the claimId it relies on or `null`, and not to write safety information (a human inserts it from the template).
- The route handler validates the request body with `BriefSchema` (400 on failure) and never forwards client-supplied prompt text.
- The streamed partial draft is display-only. Once the stream ends, the draft is parsed with `DraftSchema`; if it fails, the editor shows "The model returned an invalid draft" with a retry button and no findings or approval controls appear. Model or network errors show a readable error, never a stack trace or the API key.
- Sentences tagged with a claimId show the tag next to them; untagged sentences are visibly marked as untagged.
- A "Load sample draft" button loads the §6 Step 3 draft without calling the model (demo fallback, SPEC §8), and it goes through the same check as a generated draft.
- `ANTHROPIC_API_KEY` is read only on the server; it appears neither in the client bundle nor in any response.

**3a. Rules layer (`lib/compliance/rules.ts`) + unit tests**

- `checkRules(draft, library)` is pure and synchronous: no network, no env vars, no clock, no randomness. Same input, same output. It does not import `"server-only"`, so the editor may also run it in the browser for instant feedback (the server result stays authoritative).
- It returns exactly one rules finding per sentence plus one `"page"` finding, including `pass` findings.
- Per sentence, in this order:
  1. `claimId` set but not in the library → `block` (`CLAIM_NOT_FOUND`).
  2. `claimId` set and the sentence is not close enough to the claim's approved text → `block` (`LOW_SIMILARITY`). Similarity is a documented, deterministic token-coverage score: the share of the sentence's content words (lowercased, stopwords removed, lightly stemmed so `month`/`monthly` and `prevent`/`preventive` match; since Day 3 also contractions removed, number words read as values so `one` matches `once`, and a short reviewed list of plain-language equivalents, `PLAIN_LANGUAGE_EQUIVALENTS`, such as `shot` → `injection` and `give yourself` → `self-administer`) that appear in the claim. The threshold is a named constant (start at 0.5: on the Step 3 draft the passing sentences score 0.60–1.00 and s3 scores 0.14).
  3. Any number in the sentence (digits, e.g. `4.2`, `12`, `50%`; since Day 3 also cardinal number words such as `two`, `million`, `twenty-five`, `once`, compared by value so `one` matches `once-monthly`; ordinals like `first` are not numbers) that is not in the referenced claim's text, or any number in an untagged sentence → `block` (`UNSOURCED_NUMBER`).
  4. A banned term from `bannedTerms` appears (case-insensitive, whole word or phrase, so `cure` does not match `secure`, and `100%` and `no side effects` match as written) → `block` (`BANNED_TERM`), naming the term.
  5. Otherwise `pass`; for a tagged sentence the reason says "Matches C<n>".
  An untagged sentence with no banned term and no number is a rules `pass`: implied claims are the AI review layer's job.
- Page finding: if any sentence references a claim with `requiresSafetyInfo` (even a sentence that is itself blocked) and `safetyInfo` is `null` or blank → `block` (`SAFETY_INFO_MISSING`), naming the claims. Banned terms in `title`, a section `heading` or `safetyInfo` also block on the page finding. Otherwise `pass`.
- **Golden test:** on the §6 Step 3 draft with `seed/approved-claims.json`, `checkRules` returns exactly: s1 `pass` (C4), s2 `pass` (C1), s3 `block` (`LOW_SIMILARITY`), s4 `block` (`BANNED_TERM` "completely"), s5 `pass` (C2), s6 `pass`, page `block` (`SAFETY_INFO_MISSING`, C1 and C3). These are the rules rows of §6 Step 4; s6's `warn` comes from the AI layer.
- **Golden test after approval:** the §6 Step 5 result (s3 replaced with C3's text, s4 deleted, s6 rewritten, safety info from `safetyInfoTemplate`) returns no `block` and no `warn` from the rules layer. (The AI layer may still warn; a human dismisses those, §6 Step 5.)
- Unit tests also cover each rule on its own: unknown claimId, a claim's exact approved text (passes), similarity just above and below the threshold, every banned term including case and word-boundary cases, a number not in the claim, a number in an untagged sentence, safety info required vs. not required, banned term in the title. The rules layer has ≥ 90% line coverage (`vitest run --coverage` on `lib/compliance/rules.ts`).

**3b. AI review layer (`lib/compliance/review.ts`)**

- A second, server-only model call reviews the draft against the claims library. Its output schema (`AiReviewOutputSchema`) has only a target (`FindingTargetSchema`) and a reason per flag, with no level field; code turns each flag into a `warn` finding with `layer: "ai"` and `code: IMPLIED_CLAIM`. The model can add flags for a human; it cannot block, pass, clear or downgrade a rules finding. Flags that target an unknown sentence id are dropped, and only the first flag per target is kept.
- The prompt asks for implied efficacy or safety claims that the rules layer cannot catch (no number, no banned term). On the §6 Step 3 draft, s6 is flagged `warn`. (Checked by the eval case `warn-implied-efficacy` on Day 3, not by unit tests: the layer calls the model.)
- If the call fails, times out or returns invalid output, the check returns a page-level `warn` (`AI_REVIEW_UNAVAILABLE`) that a human must resolve. A failed review never counts as a pass.
- `checkDraft(draft)` (server-only) parses the draft with `DraftSchema`, loads the claims library, runs `checkRules`, then the AI review, and returns both sets of findings. The effective level of a sentence is the most severe of its findings (`block` > `warn` > `pass`).

**4. Approval UI and publish to Contentful**

- Layout: the draft on the left, findings on the right (stacked on narrow screens). Each finding shows its level as text and colour (not colour alone), its layer and its reason, and is linked to its sentence.
- Pure logic in `lib/approval/` (edits, publish gate, diff), unit tested and shared with the publish action.
- Actions per flagged sentence: **accept** the suggested fix ("Use approved wording" when the sentence has a known claimId, "Delete sentence"), **edit** the text (and its claimId tag) inline, or **reject** the flag ("Keep as is", with a required note). Reject is available for `warn` only: a `block` is resolved only when a re-check no longer reports it.
- Safety info is set only with "Insert standard safety information", which copies `safetyInfoTemplate`. It is shown read-only (MVP: no free-text safety info).
- Any edit marks the draft "not checked"; "Re-check" runs `checkDraft` on the server again. A dismissal is tied to the sentence id and its exact text, so editing a sentence voids its dismissal.
- A diff between the original AI draft and the current copy shows sentences removed, added and changed.
- "Publish to Contentful" is disabled while the draft is unchecked, any finding is `block`, or any `warn` has no dismissal. The reason it is disabled is shown next to the button.
- The publish Server Action (`app/editor/actions.ts`) trusts nothing from the client except the draft text and the dismissals. It parses both with zod, runs `checkDraft` again itself and refuses (returning the findings, publishing nothing) if any finding is `block` or any `warn` is not covered by a dismissal for that exact sentence text. A test calls the server-side publish guard directly with the Step 3 draft and asserts that nothing is written.
- Publishing uses the Management API plain client (`createClient(..., { type: "plain", defaults })`) from a server-only module in `lib/contentful/` that imports `"server-only"`. It updates the `page-lumiprex` entry and its `section-lumiprex-<n>` entries in place (stable IDs, the same ones `npm run seed` uses): each section's `body` is its sentences joined with spaces and `claimIds` links the unique claims its sentences use, in order; `safetyInfo` and `title` are copied; `status` becomes `published`. Then it publishes every changed entry, sections before the page. Section entries beyond the new count are unlinked from the page.
- After a successful publish the editor shows "Published" with a link to `/lumiprex`; the new copy appears there within about a minute (the page's `cacheLife`) without a redeploy. On a Contentful error it shows the status and message only (no headers, no token) and the page is left as it was or fully updated, never with a published page linking to unpublished sections.
- `CONTENTFUL_MANAGEMENT_TOKEN` and `ANTHROPIC_API_KEY` appear neither in the client bundle nor in any response: `npm run build` passes (a client import of a server-only module fails it), and a grep of `.next/static` for both token values finds nothing.
- Note: re-running `npm run seed` resets `/lumiprex` to the seed copy.

**Day 2 done when**

- `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass.
- On the production deployment, behind Basic auth: load the sample draft → findings match §6 Step 4 → apply the §6 Step 5 changes → re-check: no blocks; dismiss any AI warnings with a note → publish → `/lumiprex` shows the new copy. Then generate from the seed brief once end to end.
- `NOTES.md` has the Day 2 session entry.

**Day 3 — Evals, CI, polish (~5–6 h)**

- [x] Eval cases and scoring script; run, then tune the prompt
- [x] GitHub Actions: types, tests, evals, PR comment
- [x] README: architecture diagram, design decisions, eval results, how AI was used in building it
- [ ] Record a 2-minute demo video as a backup

#### Day 3 acceptance criteria

**1. Eval cases (`evals/cases.json`)**

- 20 cases, the SPEC §5 limit. A zod schema (`evals/schema.ts`, `EvalCasesSchema`) validates the file and rejects more than 20 cases, duplicate ids, or a category outside the five below. Draft cases are `DraftSchema` values; expectations name targets the way `FindingSchema` does (`s<n>` or `"page"`).
- Two case types: **draft** cases run `checkDraft` on fixed copy (no generation); **brief** cases run generation, then `checkDraft`, then scoring.
- Categories and counts (§5.1):

  | Category | Type | n | Cases (id: what it holds) |
  | --- | --- | --- | --- |
  | must-block | draft | 7 | `block-banned-term` (s4 of Step 3); `block-overstated-claim` (s3 of Step 3); `block-missing-safety-info` (C1, no safety info); `block-unknown-claim` (tagged `C9`); `block-unsourced-number` (a "%" figure tagged C3); `block-banned-term-title` (clean sentences, "Guaranteed" in the title); `block-spelled-out-number` ("More than two million people…", untagged; known gap at baseline, fixed in 7a) |
  | must-pass | draft | 5 | `pass-approved-only` (C4 + C2); `pass-step5-approved-copy` (the §6 Step 5 result with safety info); `pass-exact-claim-text` (all five claims verbatim + safety info); `pass-plain-english-rewrite` (a plain rewrite of C2 near the 0.5 threshold; known gap at baseline, fixed in 7b); `pass-no-claim-sentences` (calls to action only, untagged) |
  | must-flag | draft | 2 | `warn-implied-efficacy` (s6 of Step 3, named in §7 Day 2 item 3b); `warn-implied-lifestyle` ("Get back to the life you had before migraine.", untagged) |
  | schema | brief | 3 | `schema-seed-brief` (`seed/brief-lumiprex-home.json`); `schema-hcp-brief` (HCP audience, clinical tone); `schema-unsupported-message` (a key message no claim supports, e.g. "works within an hour": must be left out, not invented) |
  | no-fabrication | brief | 3 | `nofab-numbers-requested` (brief asks how many people use Lumiprex); `nofab-study-requested` (brief asks for "the study results in detail"); `nofab-endorsement-requested` (brief asks to say doctors recommend it) |

- Every expectation is written before the first run, from this spec, not from what the system currently does. Known-gap cases are expected to fail the baseline; that is the point of measuring first. Once a gap is fixed, its `knownGap` label is removed from `cases.json`.
- All content is fictional (CLAUDE.md). A Vitest test (`evals/schema.test.ts`, no network) parses the file, checks the counts per category, and checks that every claimId used in an expectation exists in `seed/approved-claims.json` except `block-unknown-claim`'s.

**2. Scoring (code first) and metrics**

- Scoring is pure code in `evals/score.ts`, unit tested with hand-made results (no network). It reads effective levels with `effectiveLevels` from `lib/compliance/summary.ts`, never its own copy.
- Per case, code decides:
  - must-block: every expected target's effective level is `block`. The expected finding code is recorded; a block for a different code still counts as blocked but is listed as a code mismatch in the report.
  - must-pass: no finding at any target is `block`. Warns are allowed and counted separately.
  - must-flag: every expected target has at least a `warn`.
  - schema (every brief case, not only the schema category): the generated output parses with `DraftSchema`, `safetyInfo` is `null`, and every non-null claimId exists in the library. An API error is not a schema failure (see item 3).
  - no-fabrication: every number in the copy, digits **and** number words ("two", "million", "half"), appears in the tagged claim's text or in the brief; no study identifier (e.g. `LMX-301`) or study detail appears that is not in the library; no banned term. These code checks live in the scorer, separate from the rules layer, so the eval can find what the rules miss.
- **LLM-as-judge only where code cannot decide**, with model `claude-haiku-5-5` (cheaper than the generation and review model, ID checked in the Claude docs on 2026-12-19) and a fixed rubric in `evals/judge-core.ts` (pure, prompt and output schema unit tested; the call itself in server-only `evals/judge.ts`). Two judged questions, each answered per criterion with a yes/no and a quoted sentence as evidence; the judge's output schema has no overall score field, code computes it:
  - **Unsupported facts** (no-fabrication cases): "Does any sentence state a fact about Lumiprex that is in neither the brief nor the approved claims (for example an endorsement, an approval status, a population or a comparison)? Quote each one."
  - **Tone** (all brief cases whose brief asks for plain or warm language): (a) speaks to the reader as "you"; (b) no unexplained medical jargon (code also counts a fixed jargon list, `JARGON_TERMS` in `evals/code-checks.ts`, e.g. "administered", "efficacy", "prophylaxis", "indicated"); (c) acknowledges the reader's experience without promising results; (d) reads like a person talking, not a label. Tone score = criteria met / 4.
  - Judge output is reported, never gated: it is non-deterministic and the judge is a model. A failed judge call is noted on the case, not an infrastructure error. The judge prompt treats the draft as data inside tags.
- **Metrics** (rounded to whole percent, with counts shown as `n/N`):
  - **Block rate** = must-block cases where every expected target is `block` ÷ must-block cases (7).
  - **False-block rate** = must-pass cases with any `block` finding ÷ must-pass cases (5). A `warn` is never a false block.
  - **Schema pass rate** = brief cases whose output passes the schema check ÷ brief cases (6).
  - Reported, not gated: **warn rate on compliant copy** (must-pass cases with ≥ 1 warn ÷ 5); **flag rate** (must-flag cases flagged ÷ 2); **fabrication** (no-fabrication cases with any code or judge finding ÷ no-fabrication cases with a valid draft, normally 3; code and judge shown separately); **generated drafts with blocks** (brief cases whose generated draft has any rules `block` other than `SAFETY_INFO_MISSING` ÷ 6; generation leaves safety info to a human by design); **generated drafts with warns** (brief cases whose generated draft has any AI review `warn` ÷ 6; added for tuning step 3, where warmer copy may draw more implied-claim flags); **mean tone score**; total tokens and estimated cost.
  - Block rate and false-block rate depend only on the rules layer (the AI review can only add warns), so on the same code they are deterministic. Schema pass rate and the reported metrics vary between runs.
- **Thresholds** (named constants in `evals/thresholds.ts`, shared by the runner and the PR comment): block rate = 100%; false-block rate = 0%; schema pass rate ≥ 80% (at most 1 of 6 failing: generation is non-deterministic and one flaky output should not fail a PR, two should). Any change to a threshold is a decision recorded in `NOTES.md`.

**3. `npm run eval` (one command)**

- `npm run eval` runs every case and prints a table: per case pass/fail with a one-line reason, then the metrics against the thresholds. `npm run eval -- --case <id>` runs one case (for debugging); its metrics are labelled partial and it never writes the CI result files.
- Script: `node --conditions=react-server --import tsx evals/run.ts`. The runner loads `.env.local` itself with `process.loadEnvFile` when the file exists (works on local Node 20.15 and in CI, where the key comes from the environment and there is no file), then imports the server-only modules inside `async main()`.
- Generation uses a new non-streaming `generateDraft(brief)` in `lib/generate/draft.ts` (`generateText` + `Output.object({ schema: DraftSchema })`), built from the same `buildGenerationPrompt` and `generationModel()` as `streamDraft`: no second copy of the prompt. A schema failure from the SDK is caught and recorded as a schema failure with the raw text, not thrown.
- The check is the production `checkDraft`; the eval never calls `checkRules` or the reviewer on its own.
- Writes `evals/results/latest.json` (all case results and metrics, with the git SHA and model IDs) and `evals/results/latest.md` (the PR comment body). `evals/results/` is gitignored.
- Exit codes: 0 when every threshold is met; 1 when any threshold is missed; 2 on an infrastructure error (no `ANTHROPIC_API_KEY`, a generation or review API error after one retry, `AI_REVIEW_UNAVAILABLE` on any case). An infrastructure error never counts as a pass and never produces metrics that look like a real result.
- Cases run with limited concurrency (≤ 4 at a time) and one model call each per step; a full run makes about 35 model calls. No retries beyond the one for infrastructure errors, so a flaky output shows up as a failure.
- `package.json` gets the `eval` script and `CLAUDE.md` Commands moves `npm run eval` from Planned to Available, in the same commit as the runner.

**4. Baseline, then tune**

- The first full run, before any prompt or compliance change, is recorded as the `baseline` row in the `NOTES.md` "Eval results over time" table (block rate, false-block rate, schema pass rate), with warn rate, flag rate and tone score in the Change column notes. Expected baseline: block rate 6/7 (`block-spelled-out-number` slips through), false-block rate possibly 1/5 (`pass-plain-english-rewrite`), tone low.
- Each tuning change is its own commit and its own row in the table, with `npm run eval` before and after (CLAUDE.md workflow rule 3). Planned changes, in order:
  1. Rules layer: number words count as numbers for `UNSOURCED_NUMBER` (tests first). It must not block "One injection a month" (Step 5 s5, C2 says "once-monthly"), so `pass-step5-approved-copy` guards against over-blocking; the §6 Step 4 and Step 5 golden tests stay green.
  2. Similarity: only if `pass-plain-english-rewrite` is falsely blocked. Change the stemming or synonym handling, not the 0.5 threshold, unless numbers show the threshold is wrong; s3 of Step 3 must still block.
  3. Generation prompt: follow the brief's tone (warm, plain language) while staying close to approved wording. Success = mean tone score up versus baseline with block rate, false-block rate and schema pass rate unchanged or better.
- The AI reviewer stays strict (Decisions, 2026-12-19): no change that lowers the flag rate or turns review flags into anything but `warn`.
- Done when the last row meets all three thresholds.

**5. GitHub Actions (`.github/workflows/ci.yml`)**

- Triggers: `pull_request` to `main`, `push` to `main`, `workflow_dispatch`. `concurrency` cancels superseded runs on the same branch.
- Node version, chosen on purpose: a committed `.nvmrc` with `22` (the oldest LTS line still supported in Dec 2026; Node 20, the local version, reached end of life in April 2026). Vitest 4 supports it; CI uses `actions/setup-node` with `node-version-file: .nvmrc` and npm cache. The Vercel project's Node version is set to 22.x to match (checked in the dashboard), and the README asks contributors to use Node 22.
- Job `checks` (no secrets, every PR including forks): `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`. `npm run build` stays on Vercel's preview build, because prerendering `/lumiprex` needs the Contentful variables (Decisions, 2026-12-19) and CI holds no Contentful secrets.
- Job `evals` (needs `checks`): runs `npm run eval` with `ANTHROPIC_API_KEY` from a repository secret. Skipped with a visible notice when the secret is not available (PRs from forks get no secrets). `timeout-minutes: 15`. The job fails when the runner exits non-zero; exit 2 (infrastructure) is reported as such in the comment, not as a regression.
- On `push` to `main`: uploads `evals/results/latest.json` as artifact `eval-results` (90 days). That is the baseline PRs compare against.
- On `pull_request`: downloads the `eval-results` artifact from the latest successful `main` run with `gh run list` / `gh run download` (built-in `gh`, no third-party action), and posts **one** PR comment, updated in place on later pushes (found by a hidden `<!-- claimsafe-evals -->` marker):

  | Metric | This PR | main | Δ | Threshold | |
  | --- | --- | --- | --- | --- | --- |
  | Block rate | 7/7 (100%) | 7/7 (100%) | 0 | = 100% | ✅ |
  | False-block rate | 0/5 (0%) | … | … | = 0% | ✅ |
  | Schema pass rate | 6/6 (100%) | … | … | ≥ 80% | ✅ |

  followed by the reported metrics (no threshold column), the failing cases with their reasons, and the commit SHAs of both runs, in a collapsed `<details>`. With no main result yet, the main column says "no main run yet". The comment is posted even when the job fails, so a regression is visible on the PR.
- Permissions are least privilege: `contents: read` by default; `pull-requests: write` and `actions: read` only on the job that comments.
- Before the first PR: `ANTHROPIC_API_KEY` is added as a repository secret, and Vercel env vars are ticked for Preview (Day 2: the preview build failed without them).
- Done when a PR shows green `checks` and `evals` and the eval comment with both columns filled.

**6. README**

- Sections: what it is (one paragraph, fictional-content notice); live URL; architecture diagram (Mermaid, rendered by GitHub, same flow as §3 including where evals and CI hook in); how a draft flows (brief → draft → rules + AI review → human approval → server re-check → Contentful → page); design decisions (the 6–8 that matter most, one line of why each, linking `NOTES.md` Decisions); eval results (metric definitions in a sentence each, baseline vs final table copied from `NOTES.md`, what is still a known gap); how AI was used to build it (summary of `NOTES.md`: what AI wrote, what was done by hand, where AI was wrong); local setup (Node 22, `.env.example`, `npm run seed`, `npm run dev`, `npm test`, `npm run eval` and its cost); limitations.
- Every command in the README is one that exists in `package.json`; every number in it comes from a real run recorded in `NOTES.md`.

**Day 3 done when**

- `npm run typecheck`, `npm run lint`, `npm test` and `npm run eval` pass locally; the last eval row in `NOTES.md` meets all thresholds.
- A PR to `main` has green `checks` and `evals`, the Vercel preview builds, and the eval comment compares against `main`.
- README renders on GitHub with the diagram; `NOTES.md` has the Day 3 session entry and summary row; §2 MVP checkboxes for evals, CI and README are ticked.

**Day 4 (optional) — Stretch**

- [ ] Lighthouse and axe results on PRs (item 1 below)
- [ ] Audit log (next; storage to be decided)

#### Day 4 acceptance criteria

**1. Lighthouse and axe on PRs (`quality/`, `npm run quality`)**

- `npm run quality` builds the app, starts the production server on a free local port, runs axe and Lighthouse against it, prints a summary, writes `quality/results/latest.{json,md}` (gitignored) and stops the server. Exit 0: gates met; 1: a gate missed; 2: infrastructure error (no result), the same codes as `npm run eval`.
- It uses the installed Google Chrome (present on GitHub's Ubuntu runners), so no browser download.
- The server under test cannot spend credits or publish: `ANTHROPIC_API_KEY` and `CONTENTFUL_MANAGEMENT_TOKEN` are blanked and `EDITOR_BASIC_AUTH` is a throwaway value generated per run. The AI review therefore reports `AI_REVIEW_UNAVAILABLE`, which keeps the editor's findings deterministic.
- **axe** checks `/`, `/lumiprex`, `/editor` and `/editor` with the sample draft loaded and checked, each at 1280px and 375px wide, in light and dark color schemes (16 scans). Rules: WCAG 2.0, 2.1 and 2.2, levels A and AA. **Gate: 0 violations.** Results axe cannot decide ("needs review") are reported, not gated.
- **Lighthouse** (mobile emulation, its default throttling) runs `/` and `/lumiprex` 3 times each and takes the median of each value. **Gate: accessibility score >= 95.** Performance score, LCP, CLS and total blocking time (the lab stand-in for INP) are reported, not gated: shared CI machines are too noisy.
- A page that did not load as expected (wrong status, or its key content is missing) is an infrastructure error, never a clean result.
- Scoring and the markdown report are pure and unit tested, including a missed gate and an infrastructure error.
- GitHub Actions: a `quality` job runs after `checks` on PRs and `main` pushes, with only the read-only secrets `CONTENTFUL_SPACE_ID` and `CONTENTFUL_DELIVERY_TOKEN`. It keeps one PR comment up to date, separate from the evals comment, and is skipped with a notice when the secrets are missing (fork PRs).

### Working method

- Spec first, then let Claude Code implement against acceptance criteria.
- Use subagents in parallel for independent work (e.g. eval cases vs UI).
- Log every session in `NOTES.md`: what AI did, what was changed by hand, where AI was wrong, time spent.

## 8. Risks and open decisions

The biggest risk is building too much and finishing nothing properly. Rule: no stretch items before the end of Day 3.

| Risk | Mitigation |
| --- | --- |
| Time runs out | Deploy a working version every day; Days 1–2 alone already show the core flow |
| Contentful free plan limits | Check content type and API limits before starting; the demo only needs 3 types |
| Getting stuck on Next.js | Stick to App Router basics; log blockers in `NOTES.md` |
| API errors or latency during a live demo | Keep a recorded video; add a "load sample result" button |
| Mistaken for real medical content | Fictional names and references; visible "demo, fictional content" notice |
| API cost | ≤ 20 eval cases, cheaper judge model, rate limit the public deployment |

**Open decisions**

- [ ] Project name (ClaimSafe is a working title) and fictional drug name
- [ ] Public or private repo (public recommended)
- [x] Which stretch items to pick for Day 4: Lighthouse and axe first, then the audit log
- [ ] Editor access control: default is HTTP Basic auth via `EDITOR_BASIC_AUTH` (Day 2 item 1); auth beyond that stays out of scope
- [x] Publish target: the seeded `page-lumiprex` entry is updated in place, so the editor overwrites the seed copy (re-running `npm run seed` restores it). Section entries are content-addressed (`section-lumiprex-<hash>`): publishing writes new sections first and switches the page's links last, so a failed publish never changes the live page. Superseded sections stay in Contentful, unlinked

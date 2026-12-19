# ClaimSafe — Project Spec

ClaimSafe is an AI content assistant for pharmaceutical brand websites. An agency writer fills in a brief, AI drafts structured page copy, the system flags any medical claim that is not pre-approved, a human reviews every flag, and only approved content is published to Contentful and rendered by a Next.js brand page. Evals and CI guard the whole pipeline.

> Demo project. The drug (Lumiprex), the company (Northvale Pharma), all claims and all study references are fictional.

## 1. Why this exists

In pharma marketing, every statement about efficacy or safety on a brand site must come from a list of claims approved by the client's medical, legal and regulatory (MLR) review. Writing copy is slow, and review is slower. ClaimSafe shows one way to use AI for the drafting while keeping publishing decisions with deterministic rules and humans.

Core principle: **AI drafts. Rules check. Humans decide.** The model never decides what is publishable.

## 2. Scope

The MVP is one end-to-end flow: brief → AI draft → compliance check → human approval → publish → brand page. Few features, each done properly.

### MVP (must have)

- [ ] Next.js brand page that reads a `brandPage` entry from Contentful and renders it
- [ ] Editor page: enter a brief, AI generates structured content (title, sections of sentences, safety information)
- [ ] Compliance check: every medical claim is matched against the approved-claims library; unapproved claims are flagged with a reason
- [ ] Approval UI: accept, edit or reject each flag; publishing to Contentful is only possible once every flag is resolved
- [ ] 15–20 eval cases, runnable with one command
- [ ] GitHub Actions: type check, lint, unit tests and evals on every PR
- [ ] Deployed to Vercel, with a README covering architecture and design decisions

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
  A["Editor page<br/>(Next.js client)<br/>enter brief, stream draft"] --> B["Generate<br/>(Server Action)<br/>AI SDK generateObject + zod<br/>approved claims in prompt"]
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
2. A Server Action calls the AI SDK with structured output (`generateObject` / `streamObject` + a zod schema) and includes the approved-claims library in the prompt.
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

### Step 5 — Human approval

1. s3: replace with C3's approved wording.
2. s4: delete.
3. s6: rewrite as "Talk to your doctor about whether Lumiprex is right for you." (not an efficacy claim).
4. Safety info: "Insert standard safety information" adds C5 and the required boilerplate from a template.
5. Re-check: everything passes, and "Publish to Contentful" becomes available.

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

- [ ] Review this spec and `CLAUDE.md` with Claude Code; add acceptance criteria per feature if missing
- [ ] Create the Next.js app (App Router, TypeScript, Tailwind), push to GitHub, connect Vercel
- [x] Create the Contentful space and three content types; import the seed brand and claims by script
- [ ] Brand page reads from Contentful and renders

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

- [ ] Editor page and brief form
- [ ] Structured generation with the AI SDK (zod schema, streaming)
- [ ] Rules layer + unit tests, then the AI review layer
- [ ] Approval UI and publish to Contentful

**Day 3 — Evals, CI, polish (~5–6 h)**

- [ ] Eval cases and scoring script; run, then tune the prompt
- [ ] GitHub Actions: types, tests, evals, PR comment
- [ ] README: architecture diagram, design decisions, eval results, how AI was used in building it
- [ ] Record a 2-minute demo video as a backup

**Day 4 (optional) — Stretch**

- [ ] Pick one or two of: Lighthouse CI, axe, PR review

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
- [ ] Which stretch items to pick for Day 4

# NOTES.md — Development log

A running log of how this project was built with AI. One entry per work session, newest first. Keep entries short and honest: what went wrong is as useful as what went right.

## Summary

Update at the end of each day.

| Day | Hours | Main outcome | Share of code AI wrote (rough) | Notable AI mistakes |
| --- | --- | --- | --- | --- |
| 1 | _(fill in)_ | Seed script + Contentful content model; `/lumiprex` renders from Contentful, live at claimsafe-alpha.vercel.app | ~95% (docs, schemas, seed, delivery client, page); hand: Contentful/Vercel setup | Claimed nonexistent pending AGENTS.md changes; first seed error output printed request headers (token suffix); didn't warn that prerendering makes Vercel builds need Contentful env vars |
| 2 | _(fill in)_ | Editor: brief → streamed draft → rules + AI review → approval with notes → server-checked publish to Contentful; 160 unit tests; live behind Basic auth | ~95% (all code, tests, spec criteria); hand: `EDITOR_BASIC_AUTH` locally and on Vercel, decisions | Proposed Vitest 5 without checking the Node requirement; first `vitest.config.ts` failed to load (CJS package); browser test with credentials in the URL broke every `fetch` |
| 3 | _(fill in)_ | 20 eval cases + `npm run eval` (code-first scoring, Haiku judge reported only); baseline 6/7, 1/5, 6/6 → after three tuning steps 7/7, 0/5, 6/6, tone 0.25 → 0.50; GitHub Actions (checks, evals, PR comment vs main); README; merged and live | ~95% (cases, scoring, runner, rules and prompt tuning, CI, README); hand: decisions, GitHub secret, Vercel verification code | Counted the digits in a study ID as a number; defined "generated drafts with blocks" so it would always read 100%; CI baseline lookup would have failed on the first PR; a README draft cited numbers NOTES didn't record; typecheck only passed locally because of a leftover `.next` |
| 4 | _(fill in)_ | `npm run quality`: axe (16 scans) and Lighthouse, with a CI job and PR comment | ~100% (spec criteria, runner, tests, CI); hand: choice of item, GitHub secrets | First version returned "gate missed" when the build failed |

## Eval results over time

| Date | Change | Block rate | False-block rate | Schema pass rate |
| --- | --- | --- | --- | --- |
| 2026-12-20 | baseline (`0997e2e`, before any tuning). Fails: `block-spelled-out-number` (AI review warned, rules did not block), `pass-plain-english-rewrite` (similarity 0.29). Reported: warn rate 1/5 (title of Step 5 copy), flag rate 2/2, fabrication 0/3 code and judge, generated blocks 0/6, tone 0.25 on all 5 warm briefs (generation copies claims word for word), jargon 13, ~$0.13 | 6/7 (86%) | 1/5 (20%) | 6/6 (100%) |
| 2026-12-20 | 7a: rules layer reads number words as numbers, compared by value (run on the working tree of this commit, on top of `49f7f8f`). `block-spelled-out-number` now blocks; `pass-step5-approved-copy` ("One injection a month" vs C2 "once-monthly") still passes; no new generated blocks (0/6). Tone 0.30 (generation unchanged, so this is run-to-run noise), warn 1/5, flag 2/2, ~$0.12 | 7/7 (100%) | 1/5 (20%) | 6/6 (100%) |
| 2026-12-20 | 7b: similarity ignores contractions, reads number words as values, maps a 4-entry plain-language list (`shot` → injection, `give yourself` → self-administer). `pass-plain-english-rewrite` 0.29 → 1.00; Step 3 s3 still 0.14 (blocks), s5 0.60 → 0.80. Threshold unchanged at 0.5. Tone 0.25, warn 1/5, flag 2/2, generated blocks 0/6, ~$0.13. **All thresholds met.** | 7/7 (100%) | 0/5 (0%) | 6/6 (100%) |
| 2026-12-20 | 7c before (`5a2e53d`, new metric: warns on generated drafts): tone 0.30, jargon 13, generated warns 0/6, generated blocks 0/6, ~$0.13 | 7/7 (100%) | 0/5 (0%) | 6/6 (100%) |
| 2026-12-20 | 7c: generation prompt allows plainer wording that keeps every qualifier (and the placebo figure), names the rules layer's plain-language equivalents, allows warm non-claim sentences that imply no result, and asks for "you" and everyday words when the brief wants warm or plain language. Tone 0.30 → 0.50 (all 5 warm briefs 0.50; four runs on the old prompt scored 0.25–0.30); jargon 13 → 3 (all on the HCP brief, which keeps clinical wording); generated warns 0/6, generated blocks 0/6, fabrication 0/3 code and judge; still unmet per judge: "unexplained jargon" (placebo, injection-site reactions come from the claims) and "sounds human"; ~$0.16 | 7/7 (100%) | 0/5 (0%) | 6/6 (100%) |

## Decisions

Short records of choices and why (lightweight ADRs).

| Date | Decision | Why | Alternatives considered |
| --- | --- | --- | --- |
| 2026-12-19 | Seed the approved copy (SPEC §6 Step 6) as the brand page | `/lumiprex` has real content on Day 1, before the editor exists | Empty page until Day 2 publish |
| 2026-12-19 | Delivery API via plain `fetch`, not the `contentful` SDK | One query, one mapper; fewer dependencies on the public page | `contentful` npm SDK |
| 2026-12-19 | `"use cache"` + `cacheLife("minutes")`; not-found/invalid returned as values | Edits show within ~1 min; Next 16 drops custom error types across cache boundaries | Webhook revalidation (stretch), `force-dynamic` |
| 2026-12-19 | Build fails if Contentful is unreachable at build time | Never deploy a broken brand page | Render a fallback and deploy anyway |
| 2026-12-19 | Drop "Important safety information:" prefix from `safetyInfoTemplate` | Page renders it as a heading; it appeared twice | Strip at render time |
| 2026-12-19 | Vitest 4, config as `vitest.config.mts` | Vitest 5 needs Node ≥ 22.12 (local is 20.15); package is CommonJS so the config must be `.mts` | Upgrade Node; `"type": "module"` |
| 2026-12-19 | Claims library, banned terms and safety template read from `seed/approved-claims.json` at runtime | Banned terms and template aren't in the Contentful model; one source for generation and checks, same file the seed imports | Read claims from Contentful Delivery API |
| 2026-12-19 | Generation via route handler + `useObject`, not a Server Action | AI SDK 7 documents this pairing for streamed objects (`streamText` + `Output.object` + `createTextStreamResponse`) | Server Action with RSC streaming |
| 2026-12-19 | Rules similarity = token coverage with light stemming, threshold 0.5 | Deterministic and explainable; separates Step 3 (passes 0.60–1.00, s3 0.14) | Levenshtein, embeddings |
| 2026-12-19 | AI reviewer stays strict; its warnings on the approved Step 5 copy (title, sometimes s2) are dismissed by a human with a note | Both flags are defensible MLR points; warns need a human anyway; tune only with eval numbers (Day 3) | Loosen the review prompt now to make Step 5 pass clean |
| 2026-12-19 | Content-addressed section entries (`section-lumiprex-<hash>`); page links switched last | A failed publish never leaves the live page half-updated, and the seed and editor share one mapping | Update `section-lumiprex-<n>` in place (a mid-publish failure could mix old and new copy) |
| 2026-12-20 | Eval thresholds: block rate = 100%, false-block rate = 0%, schema pass rate ≥ 80% (1 of 6 may fail) | Block and false-block rates depend only on the deterministic rules layer, so a 0-tolerance gate cannot flake; generation is non-deterministic | False-block ≤ 20%; schema = 100% |
| 2026-12-20 | Judge (Haiku 5.5) only for unsupported facts and tone; reported, never gated | Code decides everything it can; a model grading a model is non-deterministic | Judge in the CI gate |
| 2026-12-20 | CI on Node 22 (`.nvmrc`); Vercel's Node setting should match | Node 20 (local) reached end of life in April 2026; 22 is the oldest supported LTS and runs Vitest 4 | Node 20 (match local); Node 24 (newest LTS) |
| 2026-12-20 | PR eval comparison via the `eval-results` artifact of the latest successful `main` push run, fetched with `gh` | No extra eval run per PR (cost), no third-party action, no results committed to the repo | Run evals on main and the PR in one job; commit a baseline file |
| 2026-12-20 | Plain-language equivalents as a short constant in `rules.ts`, not a lower threshold | The rewrite failed on a tokenizer bug ("it's" → "s") and on plain synonyms, not because 0.5 is wrong; each entry means the same as its clinical term, so nothing stronger passes; guard tests keep overstated rewrites blocked | Lower the threshold; embeddings; an MLR-owned list in `seed/approved-claims.json` (better for a real client) |
| 2026-12-20 | Quality job builds and tests on localhost, with read-only Contentful secrets | Vercel previews redirect to a login; localhost needs no bypass secret and no waiting for a deployment | Vercel protection bypass token against the preview URL |
| 2026-12-20 | Gate on 0 axe violations and Lighthouse accessibility ≥ 95; performance reported only | Accessibility results are repeatable; lab performance on shared CI machines is not | Performance budgets as a gate |
| 2026-12-20 | `axe-core` + `playwright-core` with the installed Chrome; Lighthouse 12; no `@lhci/cli` | No browser download; Lighthouse 13 and `@axe-core/playwright` need Node ≥ 22 (local is 20); a small tested report matches the evals comment | `@playwright/test`, Lighthouse CI server |

---

## Session template

Copy this block for each session.

```
### YYYY-MM-DD — <session goal>

**Time spent:** 
**Goal:** 
**What AI did:** (features, files, tests it wrote; tools used — Claude Code, subagents, skills)
**What I changed by hand:** 
**Where AI was wrong or needed correcting:** (and how I caught it — tests, review, evals)
**Prompts or techniques that worked well:** 
**Blockers / open questions:** 
**Next:** 
```

---

## Sessions

<!-- newest first -->

### 2026-12-20 — Day 4: Lighthouse and axe

**Time spent:** _(fill in)_
**Goal:** First stretch item (SPEC §7 Day 4 item 1): accessibility and performance results on every PR.
**What AI did:** (Claude Code, single session, no subagents; branch `day4/quality-checks`)
- Checked that previews are behind Vercel's login before proposing a design; wrote the acceptance criteria first.
- `npm run quality`: production build, 16 axe scans (4 page states, 2 widths, 2 color schemes), Lighthouse 3 times per public page. The server under test has no model or management key and a throwaway editor login.
- Pure scoring and report with unit tests; a `quality` CI job; the PR comment script is now shared with the evals job.
- First result: 0 violations, Lighthouse accessibility 100 and performance 98 on both pages (local machine). axe could not decide the contrast of the editor's 13 level-badge icons; they still need a human look.
**What I changed by hand:** Chose Lighthouse and axe as the first stretch item.
**Where AI was wrong or needed correcting:**
- The npm script chained `next build && …`, so a failed build would have exited 1, "gate missed", instead of 2. Caught when re-reading the exit code criteria; the runner now does the build, and a clean checkout without secrets exits 2.
**Prompts or techniques that worked well:** Not trusting a first clean run: a temporary low-contrast text on the brand page made both axe and Lighthouse fail (exit 1), so the gates do work. Testing on a clean checkout with only the two CI secrets, the lesson from Day 3.
**Blockers / open questions:** The CI job is skipped until `CONTENTFUL_SPACE_ID` and `CONTENTFUL_DELIVERY_TOKEN` are added as Actions secrets, so it has not run on GitHub yet. `npm audit` reports advisories in Lighthouse's dev-only dependencies; none in production dependencies.
**Next:** Add the secrets and check the PR comment; then the audit log (decide where it is stored).

### 2026-12-20 — Day 3: evals, tuning, CI, README

**Time spent:** _(fill in)_
**Goal:** Day 3 of SPEC §7: eval cases + scoring script (baseline, then tune), GitHub Actions with a PR comment against main, README.
**What AI did:** (Claude Code, single session, no subagents; 15 commits on `day3/evals`, merged as PR #1, `db80c45`)
- Wrote Day 3 acceptance criteria into SPEC.md first (case categories and counts, exact metric definitions, thresholds, judge rubric, CI and README contents); added a "must flag" category to §5.1.
- 20 eval cases with a zod schema and tests that pin three cases to their sources (Step 3 seed, derived Step 5 copy, seed brief), so they can't drift.
- Pure scoring, thresholds and markdown report, unit tested; non-streaming `generateDraft` sharing the streaming call's options; Haiku 5.5 judge (model ID checked in the docs) with a yes/no rubric and quoted evidence, where code computes the score and discards quotes that aren't in the copy.
- `npm run eval` runner (exit 0/1/2, results gitignored). Baseline recorded before any change, then three tuning steps, each with tests first, its own commit and its own eval row: number words (7a), plain-language similarity (7b), warm generation prompt (7c, with a "before" run on a new warns metric so the risk of warmer copy was measured).
- GitHub Actions on Node 22: `checks` and `evals` jobs, main baseline as an artifact, one PR comment updated in place; README with Mermaid diagram.
- Opened PR #1 and diagnosed its failures from the CI and Vercel logs; made the six Vercel env vars available to Preview in the browser pane, on request, without seeing or typing any value.
**What I changed by hand:** Approved each step; chose to keep the AI reviewer strict and to do the README before pushing. Added the `ANTHROPIC_API_KEY` Actions secret; entered Vercel's emailed verification code for the preview redeploy; approved the merge.
**Where AI was wrong or needed correcting:**
- Fabrication check counted the "123" in a study ID like "ABC-123" as an unsourced number. Caught by its own unit test.
- Defined "generated drafts with blocks" without noticing every generated draft blocks on missing safety info by design, so it would always read 100%. Caught on the first live smoke run; the metric now ignores that code.
- First judge typing (`Parameters<typeof Output.object>…`) didn't compile; replaced with a generic.
- The CI baseline lookup would have failed on the first PR, because `ci.yml` isn't on main yet. Caught by running the lookup read-only against the real repo before committing.
- The first README draft cited numbers NOTES didn't record (fabrication after 7c, a similarity range). Caught when checking every number against NOTES; one recorded from the saved results file, the rest cut.
- Tuning 7a correctly turned an old test red (C2's "once" under an unknown claimId is now also an unsourced number); the test was changed to keep testing claim existence, not the rule weakened.
- First CI run failed typecheck (`Cannot find name 'LayoutProps'`): Next generates that type into `.next/`, which existed locally and hid the problem. `npm run typecheck` now runs `next typegen` first; reproduced by moving `.next` aside. Lesson: check CI commands on a clean checkout.
**Prompts or techniques that worked well:** Writing the cases from the spec rather than from current behaviour, so the baseline showed the known gaps as failures; gating only on the deterministic layer so CI can't flake; scoring candidate rewrites with the real similarity function before picking the eval sentence; diagnosing the 0.29 rewrite word by word, which found a tokenizer bug instead of lowering the threshold; a "before" run whenever a new metric is added.
**Blockers / open questions:** The `evals` job is green when the API key is missing (by design, for fork PRs), so the PR comment, not the green check, proves the evals ran. Tone is 0.50: the judge still finds jargon that comes from the approved claims themselves. The new prompt is verified by evals, not yet in the editor UI. Plain-language equivalents should become an MLR-owned list for a real client.
**Deployed:** `db80c45` on https://claimsafe-alpha.vercel.app: `/` and `/lumiprex` 200; `/editor` and `POST /api/generate` 401 without a login. Main's CI run passed (7/7, 0/5, 6/6, ~$0.17) and uploaded the first `eval-results` baseline.
**Next:** Generate a warm-brief draft in the live editor; demo video; then pick Day 4 stretch items.

### 2026-12-19 — Day 2: editor, generation, compliance, approval, publish

**Time spent:** _(fill in)_
**Goal:** Day 2 of SPEC §7: editor + brief form, structured streaming generation, rules layer + Vitest, AI review, approval UI, publish to Contentful.
**What AI did:** (Claude Code, single session, no subagents; 9 commits on `day2/schemas-rules`, fast-forwarded to `main`)
- Wrote Day 2 acceptance criteria into SPEC.md before any code; one step per commit, typecheck + tests after each.
- Schemas (brief, draft with per-sentence `claimId` or explicit `null`, finding pass/warn/block, dismissal); Vitest with a golden test pinning the Step 3 sample to the JSON in SPEC.md.
- Rules layer test-first: reproduces SPEC §6 Step 4 exactly; 100% line coverage, threshold enforced. Mutation-checked by breaking `rules.ts` four ways; one mutation survived, so a plural test was added.
- Generation: `streamText` + `Output.object` in a route handler, `useObject` on the client; model ID and SDK API taken from the installed docs, not memory.
- Editor at `/editor` with Basic auth in `proxy.ts` and again in every endpoint and Server Action; AI review that can only add warnings; approval workspace (approved wording, edit/retag, delete, insert safety info, keep-as-is with a required note tied to the exact text); diff.
- Publish: pure guard that re-runs the full check on the server and ignores client findings; tests prove the Step 3 draft never reaches the writer. Content-addressed section entries, page links switched last. Seed script shares the mapping.
- Browser walkthroughs on a production build behind throwaway credentials (generated per run, never committed), including one real publish; `npm run seed` afterwards reported everything unchanged, proving the editor writes exactly the seed brand page.
**What I changed by hand:** Set `EDITOR_BASIC_AUTH` in `.env.local` and on Vercel; chose "keep the reviewer strict, dismiss its warnings with a note".
**Where AI was wrong or needed correcting:**
- Planned Vitest 5 without checking its Node requirement (≥ 22.12; local is 20). Fell back to Vitest 4.
- `vitest.config.ts` failed to load because the package is CommonJS; renamed to `.mts`.
- First approval-workspace draft nested components inside the parent, which would have reset typed notes on every render; caught in review before testing.
- Loading the editor at `http://user:pass@host/…` made every `fetch` (and so every Server Action) fail; cost a debugging round. Documented in CLAUDE.md.
- Pushed the branch before `main`, which started a preview build that failed for lack of Preview env vars; the red status briefly looked like a production failure.
- Told you the credentials-in-URL trick would sign in to production from the browser pane; it didn't. The pane can't do Basic auth at all on the deployed site.
- The AI reviewer flags the approved Step 5 copy (title, sometimes s2), and not the same way every run. SPEC said "everything passes"; changed to "a human dismisses each warning with a note".
**Prompts or techniques that worked well:** Golden tests built from the SPEC walkthrough (Step 5 derived from Step 3 by applying the edits, so fixtures can't drift); dependency-injected publish guard so "nothing is written" is a unit test; mutation-checking tests that passed first time; `npm run seed` as an end-to-end assertion after a real publish.
**Blockers / open questions:** Spelled-out numbers ("two million") slip past the number rule. Plain-English rewrites score near the 0.5 similarity threshold; tune with Day 3 evals. Generated copy is accurate but clinical (ignores "warm" tone). Old `section-lumiprex-1`/`-2` entries are unlinked leftovers in Contentful. Vercel env vars are still Production-only.
**Deployed:** `f7f929e` on https://claimsafe-alpha.vercel.app: `/` and `/lumiprex` 200; `/editor` and `POST /api/generate` 401 with a Basic challenge (also with wrong credentials). Signed-in production walkthrough: run by hand (the app's browser pane can't sign in to Basic auth, and Claude in Chrome wasn't connected): passed (sample check, edits, re-check, dismissals, publish).
**Next:** Day 3 (eval cases + runner, baseline numbers, prompt tuning, GitHub Actions, README).

### 2026-12-19 — Day 1: skeleton and content

**Time spent:** _(fill in)_
**Goal:** Day 1 of SPEC §7: acceptance criteria, scaffold cleanup, Contentful model + seed, brand page, deploy.
**What AI did:** (Claude Code, single session, no subagents)
- Filled in CLAUDE.md Commands; wrote Day 1 acceptance criteria into SPEC.md; proposed the step plan.
- Replaced create-next-app boilerplate; added `typecheck` script and `.env.example`; rewrote README.
- zod schemas (`lib/schema/`), seed brand page, `seed/load.ts` with cross-file checks (unknown claimIds, missing safety info, template drift).
- `npm run seed`: content types + entries with stable IDs, skips unchanged items; ran twice (second run all "unchanged") and read back via the Delivery API.
- Server-only delivery client with `"use cache"`; pure response mapper tested against the live response and 7 broken variants (throwaway scripts, not committed tests).
- `/lumiprex` server component; checked 200/404, single h1, no token in HTML or client bundle, no page-specific client JS, 375px and desktop screenshots.
**What I changed by hand:** Created the Contentful space and tokens, granted the CMA token organization access, connected Vercel and set its env vars.
**Where AI was wrong or needed correcting:**
- Said there were pending AGENTS.md changes to commit; there were none.
- First seed failure printed the SDK's full error, including request headers with the token's last characters. Caught on reading the output; now prints status, path and message only.
- Didn't warn up front that prerendering `/lumiprex` means the Vercel *build* needs the Contentful env vars; first deploy failed. Diagnosed by building a clean checkout with and without env vars.
- Minor: `regexp` validation needed a `flags` field (caught by typecheck); a symlinked `node_modules` doesn't work with Turbopack (used `npm ci` instead).
- Caught a seed-data issue: safety info would have shown "Important safety information" twice.
**Prompts or techniques that worked well:** Writing acceptance criteria before code; reading the bundled Next 16 docs before using `use cache`; probing the CMA API directly (`access_grant`) to find the real cause of the 401.
**Blockers / open questions:** `OrganizationAccessGrantRequired` cost time; the error code isn't documented by name. Vercel env vars were added after the only build ran, and the dashboard redeploy never started a build; a new push fixed it. Env vars are Production-only: tick Preview before PR previews (Day 3 CI). The team URL is behind Vercel login; the production domain is public.
**Deployed:** https://claimsafe-alpha.vercel.app/lumiprex returns 200 to an anonymous visitor, every sentence of SPEC §6 Step 6 present, one h1, no token in the HTML, served from Vercel's cache.
**Next:** Day 2 (editor, generation, rules layer + Vitest, approval, publish).

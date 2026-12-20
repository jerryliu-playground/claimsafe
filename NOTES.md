# NOTES.md — Development log

A running log of how this project was built with AI. One entry per work session, newest first. Keep entries short and honest: what went wrong is as useful as what went right.

## Summary

Update at the end of each day.

| Day | Hours | Main outcome | Share of code AI wrote (rough) | Notable AI mistakes |
| --- | --- | --- | --- | --- |
| 1 | _(fill in)_ | Seed script + Contentful content model; `/lumiprex` renders from Contentful, live at claimsafe-alpha.vercel.app | ~95% (docs, schemas, seed, delivery client, page); hand: Contentful/Vercel setup | Claimed nonexistent pending AGENTS.md changes; first seed error output printed request headers (token suffix); didn't warn that prerendering makes Vercel builds need Contentful env vars |
| 2 | | | | |
| 3 | | | | |

## Eval results over time

| Date | Change | Block rate | False-block rate | Schema pass rate |
| --- | --- | --- | --- | --- |
| | baseline | | | |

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

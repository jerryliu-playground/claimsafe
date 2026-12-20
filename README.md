# ClaimSafe

An AI content assistant for pharmaceutical brand websites. A writer fills in a brief, AI drafts structured page copy, a two-layer compliance check flags any medical claim that is not pre-approved, a human resolves every flag, and only approved content is published to Contentful and rendered by a Next.js brand page.

**AI drafts. Rules check. Humans decide.** The model never decides on its own what is publishable.

> Demo project. The drug (Lumiprex), the company (Northvale Pharma), all claims and all study references are fictional.

Live demo: https://claimsafe-alpha.vercel.app/lumiprex

Status: Day 1 of the build plan (scaffold and content) is done. See [SPEC.md](SPEC.md) for scope and acceptance criteria and [NOTES.md](NOTES.md) for the development log.

## Stack

Next.js (App Router) · TypeScript · Tailwind · Contentful · Vercel AI SDK + Claude · zod · Vitest · GitHub Actions · Vercel

## Getting started

Requires Node.js 20+ and a Contentful space.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm run build` | Production build |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |

More commands (`seed`, `test`, `eval`) arrive as their features land; [CLAUDE.md](CLAUDE.md) tracks the current list.

## Environment variables

See [.env.example](.env.example). All of them are server-only; never commit `.env.local`.

## Architecture and design decisions

Written up on Day 3. Until then, see [SPEC.md](SPEC.md) §3–4.

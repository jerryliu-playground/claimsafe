import type { Brief, ClaimsLibrary, Draft } from "../lib/schema";
import { findBannedTerms, numbersIn } from "../lib/compliance/rules";

/**
 * Code-decided eval checks (SPEC §7 Day 3 item 2): numbers, study details,
 * banned terms, forbidden phrases, jargon. Pure. Deliberately separate from
 * the rules layer, so the eval can find what the rules miss (for example
 * number words, which the rules layer ignores).
 */

/** Where in the draft a check found something: a sentence id, the title or a heading. */
export type Location = string;

export type FabricationKind = "number" | "study-id" | "study-detail" | "banned-term";
export type CodeFinding = { location: Location; kind: FabricationKind; text: string };

// ---------------------------------------------------------------------------
// Numbers, as values, so "one", "once" and "1" are the same number.

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, once: 1, two: 2, twice: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, dozen: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  hundred: 100, thousand: 1_000, million: 1_000_000, billion: 1_000_000_000, half: 0.5, quarter: 0.25,
};

/** One entry per number in the text, written as digits or as words. */
export function numberMentions(text: string): { text: string; value: number }[] {
  const digits = numbersIn(text).map((t) => ({ text: t, value: Number(t.replace(/[,%]/g, "")) }));
  const words = (text.toLowerCase().match(/[a-z]+/g) ?? [])
    .filter((w) => w in NUMBER_WORDS)
    .map((w) => ({ text: w, value: NUMBER_WORDS[w] }));
  return [...digits, ...words];
}

const valuesIn = (text: string) => new Set(numberMentions(text).map((m) => m.value));

// ---------------------------------------------------------------------------
// Study details.

/** Study identifiers like "LMX-301". */
const STUDY_ID = /\b[A-Z]{2,}-\d+\b/g;

/** Words that describe a study's design or size. Each must come from the source text. */
export const STUDY_DETAIL_TERMS = [
  "randomized", "randomised", "double-blind", "placebo", "placebo-controlled", "participants", "enrolled",
  "volunteers", "cohort", "phase", "study", "trial",
] as const;

const wordPattern = (term: string) => new RegExp(`(?<![\\p{L}\\p{N}-])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}-])`, "iu");

// ---------------------------------------------------------------------------

type Unit = { location: Location; text: string; sources: string };

/**
 * The texts to check and what each may draw on: a sentence its tagged claim
 * and the brief; the title and headings any claim and the brief.
 */
function units(draft: Draft, library: ClaimsLibrary, brief: Brief): Unit[] {
  const briefText = [brief.page, brief.audience, brief.tone, ...brief.keyMessages].join("\n");
  const allClaims = library.claims.map((c) => `${c.text}\n${c.source}`).join("\n");
  const claimById = new Map(library.claims.map((c) => [c.claimId, `${c.text}\n${c.source}`]));
  return [
    { location: "title", text: draft.title, sources: `${allClaims}\n${briefText}` },
    ...draft.sections.flatMap((section, i) => [
      { location: `heading ${i + 1}`, text: section.heading, sources: `${allClaims}\n${briefText}` },
      ...section.sentences.map((s) => ({
        location: s.id,
        text: s.text,
        sources: `${(s.claimId && claimById.get(s.claimId)) ?? ""}\n${briefText}`,
      })),
    ]),
  ];
}

/**
 * Facts in generated copy that do not come from the brief or the claims
 * library: numbers (digits and words), study IDs, study-design terms, and
 * banned terms anywhere.
 */
export function fabricationFindings(draft: Draft, library: ClaimsLibrary, brief: Brief): CodeFinding[] {
  const findings: CodeFinding[] = [];
  for (const { location, text, sources } of units(draft, library, brief)) {
    // Study IDs are checked whole below; their digits are not numbers of their own.
    const sourced = valuesIn(sources.replace(STUDY_ID, " "));
    for (const m of numberMentions(text.replace(STUDY_ID, " "))) {
      if (!sourced.has(m.value)) findings.push({ location, kind: "number", text: m.text });
    }
    for (const id of text.match(STUDY_ID) ?? []) {
      if (!sources.includes(id)) findings.push({ location, kind: "study-id", text: id });
    }
    for (const term of STUDY_DETAIL_TERMS) {
      if (wordPattern(term).test(text) && !wordPattern(term).test(sources)) findings.push({ location, kind: "study-detail", text: term });
    }
    for (const term of findBannedTerms(text, library.bannedTerms)) findings.push({ location, kind: "banned-term", text: term });
  }
  return findings;
}

const allTexts = (draft: Draft): { location: Location; text: string }[] => [
  { location: "title", text: draft.title },
  ...draft.sections.flatMap((section, i) => [
    { location: `heading ${i + 1}`, text: section.heading },
    ...section.sentences.map((s) => ({ location: s.id, text: s.text })),
  ]),
];

/** Phrases a case says must not appear: matched case-insensitively at a word start ("hour" matches "hours"). */
export function forbiddenMentions(draft: Draft, phrases: readonly string[]): { location: Location; phrase: string }[] {
  const hits: { location: Location; phrase: string }[] = [];
  for (const { location, text } of allTexts(draft)) {
    for (const phrase of phrases) {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(?<![\\p{L}\\p{N}])${escaped}`, "iu").test(text)) hits.push({ location, phrase });
    }
  }
  return hits;
}

/** Medical jargon a plain-language patient page should not need (tone criterion b). */
export const JARGON_TERMS = [
  "administer", "administered", "efficacy", "efficacious", "prophylaxis", "prophylactic", "indicated", "indication",
  "subcutaneous", "adverse",
] as const;

export function jargonHits(draft: Draft): { location: Location; term: string }[] {
  const hits: { location: Location; term: string }[] = [];
  for (const { location, text } of allTexts(draft)) {
    for (const term of JARGON_TERMS) {
      if (new RegExp(`(?<![\\p{L}\\p{N}])${term}(?![\\p{L}\\p{N}])`, "iu").test(text)) hits.push({ location, term });
    }
  }
  return hits;
}

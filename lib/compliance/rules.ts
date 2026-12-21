import type { ApprovedClaim, ClaimsLibrary, Draft, DraftSentence, Finding, FindingCode } from "../schema";

/**
 * Rules layer: deterministic compliance checks (SPEC §4.3, §7 Day 2 item 3a).
 *
 * Pure and synchronous: no network, no env vars, no clock, no randomness.
 * Safe to run in the browser for instant feedback; the server's result is the
 * one that counts. Returns one finding per sentence, then one for the page.
 */

/** Minimum share of a sentence's content words that must appear in its claim. */
export const SIMILARITY_THRESHOLD = 0.5;

export type RulesLibrary = Pick<ClaimsLibrary, "claims" | "bannedTerms">;

// ---------------------------------------------------------------------------
// Similarity: token coverage of the sentence by the approved claim text.

const STOPWORDS = new Set(
  (
    "a an the is are was were be been being can could may might will would should " +
    "that this these those to of in on at by for with from as and or but if than " +
    "it its your you our we they their them he she his her had has have do does did " +
    "about whether so not vs"
  ).split(" "),
);

/** Light suffix stripping, first matching rule only, never below a minimum stem length. */
const SUFFIX_RULES: ReadonlyArray<[suffix: string, replacement: string, minStem: number]> = [
  ["ies", "y", 3],
  ["ive", "", 4],
  ["ly", "", 4],
  ["ing", "", 4],
  ["ed", "", 4],
  ["s", "", 3],
];

function stem(word: string): string {
  for (const [suffix, replacement, minStem] of SUFFIX_RULES) {
    if (!word.endsWith(suffix)) continue;
    const base = word.slice(0, -suffix.length);
    if (suffix === "s" && base.endsWith("s")) return word; // "glass", not "glas"
    return base.length >= minStem ? base + replacement : word;
  }
  return word;
}

/**
 * Plain words for the claims library's clinical terms, mapped to the clinical
 * form before comparing (Day 3, eval tuning 7b). Applied to the sentence and
 * the claim alike, so they match in both directions. Keep this list short:
 * every entry must mean the same as its target, never more.
 */
export const PLAIN_LANGUAGE_EQUIVALENTS: Readonly<Record<string, string>> = {
  "give yourself": "self-administer",
  "give themselves": "self-administer",
  shot: "injection",
  shots: "injection",
};

const EQUIVALENT_PATTERNS = Object.entries(PLAIN_LANGUAGE_EQUIVALENTS).map(
  ([plain, clinical]) => [new RegExp(`(?<![a-z])${plain.replace(/\s+/g, "\\s+")}(?![a-z])`, "g"), clinical] as const,
);

/** "it's" → "it", "aren't" → "are not": a contraction is not a content word of its own. */
const expandContractions = (text: string) => text.replace(/n['’]t\b/g, " not").replace(/['’](?:s|re|ve|ll|d|m)\b/g, "");

/**
 * Lowercased content words, stemmed. Numbers, as digits or words, become
 * their value ("once", "one" and "1" → "1"), the same reading as the number
 * rule.
 */
function contentWords(text: string): string[] {
  let normalized = expandContractions(text.toLowerCase());
  for (const [pattern, clinical] of EQUIVALENT_PATTERNS) normalized = normalized.replace(pattern, clinical);
  const tokens = normalized.match(/[a-z]+|\d+(?:[.,]\d+)*%?/g) ?? [];
  return tokens
    .filter((t) => !STOPWORDS.has(t))
    .map((t) => {
      if (/^\d/.test(t)) return String(Number(t.replace(/[,%]/g, "")));
      return t in NUMBER_WORDS ? String(NUMBER_WORDS[t]) : stem(t);
    });
}

/**
 * Share (0–1) of the sentence's content words that also appear in the claim.
 * A sentence with no content words scores 0.
 */
export function similarity(sentence: string, claim: string): number {
  const words = contentWords(sentence);
  if (words.length === 0) return 0;
  const claimWords = new Set(contentWords(claim));
  return words.filter((w) => claimWords.has(w)).length / words.length;
}

// ---------------------------------------------------------------------------
// Numbers and banned terms.

/** Numeric tokens as written: "12", "4.2", "50%", "1,000". Number words are ignored (see numberMentions). */
export function numbersIn(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)*%?/g) ?? [];
}

/** Cardinal number words and their values. Ordinals ("first") are timeframes: the similarity rule's job. */
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  zero: 0, one: 1, once: 1, two: 2, twice: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, dozen: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  hundred: 100, thousand: 1_000, million: 1_000_000, billion: 1_000_000_000, half: 0.5, quarter: 0.25,
};

const TENS = new Set(["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]);

/**
 * Every number in the text with its value: digits ("4.2", "50%") first, then
 * number words ("two", "million", "twenty-five", "once"). Compared by value,
 * so "one" matches "once-monthly" and "twelve" matches "12".
 */
export function numberMentions(text: string): { text: string; value: number }[] {
  const digits = numbersIn(text).map((t) => ({ text: t, value: Number(t.replace(/[,%]/g, "")) }));
  const words: { text: string; value: number }[] = [];
  for (const [token] of text.matchAll(/[A-Za-z]+(?:-[A-Za-z]+)*/g)) {
    const parts = token.toLowerCase().split("-");
    // "twenty-five" is one number; otherwise each part of a hyphenated word counts on its own ("once-monthly").
    if (parts.length === 2 && TENS.has(parts[0]) && (NUMBER_WORDS[parts[1]] ?? 10) < 10) {
      words.push({ text: token, value: NUMBER_WORDS[parts[0]] + NUMBER_WORDS[parts[1]] });
      continue;
    }
    for (const part of token.split("-")) {
      const value = NUMBER_WORDS[part.toLowerCase()];
      if (value !== undefined) words.push({ text: part, value });
    }
  }
  return [...digits, ...words];
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A banned term as a whole word or phrase, any case, any whitespace between words. */
function bannedTermPattern(term: string): RegExp {
  const body = term.trim().split(/\s+/).map(escapeRegExp).join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "iu");
}

/** The banned terms found in `text`, in the order of the list. */
export function findBannedTerms(text: string, bannedTerms: readonly string[]): string[] {
  return bannedTerms.filter((term) => bannedTermPattern(term).test(text));
}

const quoteList = (items: readonly string[]) => items.map((i) => `"${i}"`).join(", ");

// ---------------------------------------------------------------------------
// Checks.

type Problem = { code: FindingCode; message: string };

function toFinding(target: Finding["target"], problems: Problem[], passReason: string, claimId?: string): Finding {
  const finding: Finding = problems.length
    ? { target, level: "block", layer: "rules", codes: problems.map((p) => p.code), reason: problems.map((p) => p.message).join("; ") }
    : { target, level: "pass", layer: "rules", codes: [], reason: passReason };
  if (claimId !== undefined) finding.claimId = claimId;
  return finding;
}

function checkSentence(sentence: DraftSentence, claims: Map<string, ApprovedClaim>, bannedTerms: readonly string[]): Finding {
  const problems: Problem[] = [];
  const { claimId, text } = sentence;
  const claim = claimId === null ? undefined : claims.get(claimId);

  if (claimId !== null && !claim) {
    problems.push({ code: "CLAIM_NOT_FOUND", message: `Tagged ${claimId}, which is not in the approved-claims library` });
  }

  if (claim) {
    const score = similarity(text, claim.text);
    if (score < SIMILARITY_THRESHOLD) {
      problems.push({
        code: "LOW_SIMILARITY",
        message: `Tagged ${claim.claimId}, but too far from its approved wording (similarity ${score.toFixed(2)}, needs ${SIMILARITY_THRESHOLD}): "${claim.text}"`,
      });
    }
  }

  const sourced = new Set(claim ? numberMentions(claim.text).map((n) => n.value) : []);
  const unsourced = [...new Set(numberMentions(text).filter((n) => !sourced.has(n.value)).map((n) => n.text))];
  if (unsourced.length > 0) {
    problems.push({
      code: "UNSOURCED_NUMBER",
      message: claim
        ? `Number ${quoteList(unsourced)} is not in ${claim.claimId}`
        : `Number ${quoteList(unsourced)} with no approved claim to support it`,
    });
  }

  const banned = findBannedTerms(text, bannedTerms);
  if (banned.length > 0) {
    const prefix = claimId === null ? "No matching claim; banned" : "Banned";
    problems.push({ code: "BANNED_TERM", message: `${prefix} term ${quoteList(banned)}` });
  }

  const passReason = claim ? `Matches ${claim.claimId}` : "No claim tagged; no number or banned term";
  return toFinding(sentence.id, problems, passReason, claimId ?? undefined);
}

function checkPage(draft: Draft, claims: Map<string, ApprovedClaim>, bannedTerms: readonly string[]): Finding {
  const problems: Problem[] = [];

  const bannedIn: string[] = [];
  const titleTerms = findBannedTerms(draft.title, bannedTerms);
  if (titleTerms.length) bannedIn.push(`${quoteList(titleTerms)} in the title`);
  for (const section of draft.sections) {
    const terms = findBannedTerms(section.heading, bannedTerms);
    if (terms.length) bannedIn.push(`${quoteList(terms)} in heading "${section.heading}"`);
  }
  const safetyTerms = draft.safetyInfo ? findBannedTerms(draft.safetyInfo, bannedTerms) : [];
  if (safetyTerms.length) bannedIn.push(`${quoteList(safetyTerms)} in the safety info`);
  if (bannedIn.length) problems.push({ code: "BANNED_TERM", message: `Banned term ${bannedIn.join(", ")}` });

  // Every referenced claim counts, even from a sentence that is itself blocked.
  const requiring = [
    ...new Set(
      draft.sections
        .flatMap((s) => s.sentences)
        .map((s) => (s.claimId === null ? undefined : claims.get(s.claimId)))
        .filter((c): c is ApprovedClaim => c?.requiresSafetyInfo === true)
        .map((c) => c.claimId),
    ),
  ];
  const hasSafetyInfo = (draft.safetyInfo ?? "").trim().length > 0;
  if (requiring.length > 0 && !hasSafetyInfo) {
    problems.push({
      code: "SAFETY_INFO_MISSING",
      message: `References ${requiring.join(", ")}, which require safety information, but safety info is empty`,
    });
  }

  const passReason = requiring.length > 0 ? "Safety information present" : "No referenced claim requires safety information";
  return toFinding("page", problems, passReason);
}

/** Runs every rule on the draft: one finding per sentence (in order), then the page. */
export function checkRules(draft: Draft, library: RulesLibrary): Finding[] {
  const claims = new Map(library.claims.map((c) => [c.claimId, c]));
  const sentenceFindings = draft.sections.flatMap((section) =>
    section.sentences.map((sentence) => checkSentence(sentence, claims, library.bannedTerms)),
  );
  return [...sentenceFindings, checkPage(draft, claims, library.bannedTerms)];
}

import { z } from "zod";
import { ClaimIdSchema } from "./claim";
import { SentenceIdSchema } from "./draft";

/** The only three levels. Any `block` disables publishing (UI and server). */
export const FINDING_LEVELS = ["pass", "warn", "block"] as const;
export const FindingLevelSchema = z.enum(FINDING_LEVELS);
export type FindingLevel = z.infer<typeof FindingLevelSchema>;

/** Which layer produced a finding: deterministic rules or the AI reviewer. */
export const FINDING_LAYERS = ["rules", "ai"] as const;
export const FindingLayerSchema = z.enum(FINDING_LAYERS);
export type FindingLayer = z.infer<typeof FindingLayerSchema>;

/** Machine-readable reasons (SPEC §7 Day 2, item 3). */
export const FINDING_CODES = [
  "CLAIM_NOT_FOUND",
  "LOW_SIMILARITY",
  "UNSOURCED_NUMBER",
  "BANNED_TERM",
  "SAFETY_INFO_MISSING",
  "IMPLIED_CLAIM",
  "AI_REVIEW_UNAVAILABLE",
] as const;
export const FindingCodeSchema = z.enum(FINDING_CODES);
export type FindingCode = z.infer<typeof FindingCodeSchema>;

/** A finding is about one sentence, or about the page as a whole. */
export const FindingTargetSchema = z.union([SentenceIdSchema, z.literal("page")]);
export type FindingTarget = z.infer<typeof FindingTargetSchema>;

export const FindingSchema = z
  .object({
    target: FindingTargetSchema,
    level: FindingLevelSchema,
    layer: FindingLayerSchema,
    codes: z.array(FindingCodeSchema),
    reason: z.string().trim().min(1),
    claimId: ClaimIdSchema.optional(),
  })
  .refine((f) => f.level === "pass" || f.codes.length > 0, {
    message: "a warn or block finding needs at least one code",
    path: ["codes"],
  });
export type Finding = z.infer<typeof FindingSchema>;

const SEVERITY: Record<FindingLevel, number> = { pass: 0, warn: 1, block: 2 };

/** The most severe level (`block` > `warn` > `pass`); `pass` for none. */
export function mostSevere(levels: Iterable<FindingLevel>): FindingLevel {
  let worst: FindingLevel = "pass";
  for (const level of levels) if (SEVERITY[level] > SEVERITY[worst]) worst = level;
  return worst;
}

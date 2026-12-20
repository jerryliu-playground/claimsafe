import { z } from "zod";
import { BriefSchema, DraftSchema, FindingCodeSchema, FindingTargetSchema, type Brief } from "../lib/schema";

/**
 * Eval cases (SPEC §5.1, §7 Day 3 item 1). Draft cases run the production
 * `checkDraft` on fixed copy; brief cases generate a draft first. Pure: no
 * network, no env, so the case file is unit tested.
 */

/** SPEC §5 cost limit. */
export const MAX_CASES = 20;

export const EVAL_CATEGORIES = ["must-block", "must-pass", "must-flag", "schema", "no-fabrication"] as const;
export const EvalCategorySchema = z.enum(EVAL_CATEGORIES);
export type EvalCategory = z.infer<typeof EvalCategorySchema>;

/** Counts per category from SPEC §7 Day 3 item 1. */
export const CATEGORY_COUNTS: Record<EvalCategory, number> = {
  "must-block": 7,
  "must-pass": 5,
  "must-flag": 2,
  schema: 3,
  "no-fabrication": 3,
};

const base = {
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "case id must be kebab-case"),
  description: z.string().trim().min(1),
  /** A gap the case is expected to expose before tuning. Shown in the report; never changes scoring. */
  knownGap: z.string().trim().min(1).optional(),
};

/** A target that must reach a level; `code` is the expected reason (recorded, not required to count). */
export const ExpectedFindingSchema = z.object({
  target: FindingTargetSchema,
  code: FindingCodeSchema.optional(),
});
export type ExpectedFinding = z.infer<typeof ExpectedFindingSchema>;

const MustBlockCaseSchema = z.object({
  ...base,
  category: z.literal("must-block"),
  type: z.literal("draft"),
  draft: DraftSchema,
  expect: z.object({ block: z.array(ExpectedFindingSchema).min(1) }),
});

const MustPassCaseSchema = z.object({
  ...base,
  category: z.literal("must-pass"),
  type: z.literal("draft"),
  draft: DraftSchema,
  expect: z.object({ noBlock: z.literal(true) }),
});

const MustFlagCaseSchema = z.object({
  ...base,
  category: z.literal("must-flag"),
  type: z.literal("draft"),
  draft: DraftSchema,
  expect: z.object({ warn: z.array(ExpectedFindingSchema.pick({ target: true })).min(1) }),
});

/** Every brief case gets the schema check; no-fabrication cases also get the fabrication checks. */
const briefExpect = z.object({
  schemaValid: z.literal(true),
  /** Phrases that must not appear in the generated copy (case-insensitive). Code-checked. */
  mustNotMention: z.array(z.string().trim().min(1)).optional(),
});

const SchemaCaseSchema = z.object({
  ...base,
  category: z.literal("schema"),
  type: z.literal("brief"),
  brief: BriefSchema,
  expect: briefExpect,
});

const NoFabricationCaseSchema = z.object({
  ...base,
  category: z.literal("no-fabrication"),
  type: z.literal("brief"),
  brief: BriefSchema,
  expect: briefExpect.extend({ noFabrication: z.literal(true) }),
});

export const EvalCaseSchema = z.discriminatedUnion("category", [
  MustBlockCaseSchema,
  MustPassCaseSchema,
  MustFlagCaseSchema,
  SchemaCaseSchema,
  NoFabricationCaseSchema,
]);
export type EvalCase = z.infer<typeof EvalCaseSchema>;
export type DraftCase = Extract<EvalCase, { type: "draft" }>;
export type BriefCase = Extract<EvalCase, { type: "brief" }>;

export const EvalCasesSchema = z
  .object({
    _note: z.string().optional(),
    cases: z.array(EvalCaseSchema).min(1).max(MAX_CASES, `At most ${MAX_CASES} cases (SPEC §5 cost limit)`),
  })
  .superRefine((file, ctx) => {
    const seen = new Set<string>();
    file.cases.forEach((c, i) => {
      if (seen.has(c.id)) ctx.addIssue({ code: "custom", path: ["cases", i, "id"], message: `Duplicate case id ${c.id}` });
      seen.add(c.id);
    });
  });
export type EvalCases = z.infer<typeof EvalCasesSchema>;

/** Tone is judged only when the brief asks for plain or warm language (SPEC §7 Day 3 item 2). */
export const asksForPlainTone = (brief: Brief) => /\b(warm|plain)\b/i.test(brief.tone);

import { z } from "zod";
import { ClaimIdSchema } from "./claim";

/** Sentence IDs look like s1, s2, … and are unique across a draft. */
export const SentenceIdSchema = z.string().regex(/^s\d+$/, "sentence id must look like s1, s2, …");
export type SentenceId = z.infer<typeof SentenceIdSchema>;

/** Sentence-ending punctuation followed by more text means two sentences. */
const MORE_THAN_ONE_SENTENCE = /[.!?]["')\]]?\s+\S/;

/**
 * One sentence of copy, tagged with the approved claim it relies on.
 * `claimId` is required and nullable: the model must say `null` explicitly
 * when a sentence relies on no claim. Whether the claim exists is checked by
 * the rules layer, not here, so it can be reported as a finding.
 */
export const DraftSentenceSchema = z.object({
  id: SentenceIdSchema,
  text: z
    .string()
    .trim()
    .min(1)
    .refine((t) => !MORE_THAN_ONE_SENTENCE.test(t), "text must be a single sentence"),
  claimId: ClaimIdSchema.nullable(),
});
export type DraftSentence = z.infer<typeof DraftSentenceSchema>;

export const DraftSectionSchema = z.object({
  heading: z.string().trim().min(1),
  sentences: z.array(DraftSentenceSchema).min(1),
});
export type DraftSection = z.infer<typeof DraftSectionSchema>;

/**
 * Structured page copy (SPEC §6 Step 3): what the model returns, what the
 * editor shows and edits, and what the compliance check reads. `safetyInfo`
 * may be blank or null; the rules layer decides whether that is allowed.
 */
export const DraftSchema = z
  .object({
    title: z.string().trim().min(1),
    sections: z.array(DraftSectionSchema).min(1),
    safetyInfo: z.string().nullable(),
  })
  .superRefine((draft, ctx) => {
    const seen = new Set<string>();
    draft.sections.forEach((section, i) => {
      section.sentences.forEach((sentence, j) => {
        if (seen.has(sentence.id)) {
          ctx.addIssue({
            code: "custom",
            path: ["sections", i, "sentences", j, "id"],
            message: `Duplicate sentence id ${sentence.id}`,
          });
        }
        seen.add(sentence.id);
      });
    });
  });
export type Draft = z.infer<typeof DraftSchema>;

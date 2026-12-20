import { z } from "zod";
import { FindingTargetSchema } from "./finding";

/**
 * A human's decision to keep copy despite a `warn` ("Keep as is"). Tied to
 * the exact text it was made on (`text`: the sentence text, or the page
 * fingerprint for "page"), so editing that text voids it. Blocks cannot be
 * dismissed.
 */
export const DismissalSchema = z.object({
  target: FindingTargetSchema,
  text: z.string(),
  note: z.string().trim().min(1, "Add a note explaining why the copy is kept").max(500, "At most 500 characters"),
});
export type Dismissal = z.infer<typeof DismissalSchema>;

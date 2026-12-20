import { z } from "zod";

const field = (max: number) => z.string().trim().min(1, "Required").max(max, `At most ${max} characters`);

/**
 * What the writer enters in the editor (SPEC §6 Step 2). Validated in the
 * browser and again on the server before anything reaches the model. The
 * length limits keep the prompt small.
 */
export const BriefSchema = z.object({
  product: z.literal("Lumiprex"),
  page: field(120),
  audience: field(200),
  tone: field(200),
  keyMessages: z.array(field(200)).min(1, "Add at least one key message").max(5, "At most 5 key messages"),
});
export type Brief = z.infer<typeof BriefSchema>;

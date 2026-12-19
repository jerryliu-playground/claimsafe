import { z } from "zod";
import { ClaimIdSchema } from "./claim";

export const PAGE_STATUSES = ["draft", "approved", "published"] as const;
export const PageStatusSchema = z.enum(PAGE_STATUSES);
export type PageStatus = z.infer<typeof PageStatusSchema>;

/** One section of a page (Contentful `contentSection`). `body` is plain text. */
export const ContentSectionSchema = z.object({
  heading: z.string().trim().min(1),
  body: z.string().trim().min(1),
  claimIds: z.array(ClaimIdSchema),
});
export type ContentSection = z.infer<typeof ContentSectionSchema>;

/**
 * A brand page (Contentful `brandPage`), with sections resolved and claims
 * referenced by claimId. Used for the seed file and for what the brand page
 * renders after reading the Delivery API.
 */
export const BrandPageSchema = z.object({
  title: z.string().trim().min(1),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug must be lowercase kebab-case"),
  sections: z.array(ContentSectionSchema).min(1),
  safetyInfo: z.string().trim().min(1).nullable(),
  status: PageStatusSchema,
});
export type BrandPage = z.infer<typeof BrandPageSchema>;

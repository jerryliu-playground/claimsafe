import { z } from "zod";

/** Claim IDs look like C1, C2, … (one approved claim each). */
export const ClaimIdSchema = z.string().regex(/^C\d+$/, "claimId must look like C1, C2, …");
export type ClaimId = z.infer<typeof ClaimIdSchema>;

/** One entry of the MLR-approved claims library (Contentful `approvedClaim`). */
export const ApprovedClaimSchema = z.object({
  claimId: ClaimIdSchema,
  text: z.string().trim().min(1),
  source: z.string().trim().min(1),
  requiresSafetyInfo: z.boolean(),
});
export type ApprovedClaim = z.infer<typeof ApprovedClaimSchema>;

/** The whole library plus the rules data that ships with it (`seed/approved-claims.json`). */
export const ClaimsLibrarySchema = z
  .object({
    product: z.string().trim().min(1),
    company: z.string().trim().min(1),
    claims: z.array(ApprovedClaimSchema).min(1),
    bannedTerms: z.array(z.string().trim().min(1)),
    safetyInfoTemplate: z.string().trim().min(1),
  })
  .superRefine((lib, ctx) => {
    const seen = new Set<string>();
    lib.claims.forEach((claim, i) => {
      if (seen.has(claim.claimId)) {
        ctx.addIssue({
          code: "custom",
          path: ["claims", i, "claimId"],
          message: `Duplicate claimId ${claim.claimId}`,
        });
      }
      seen.add(claim.claimId);
    });
  });
export type ClaimsLibrary = z.infer<typeof ClaimsLibrarySchema>;

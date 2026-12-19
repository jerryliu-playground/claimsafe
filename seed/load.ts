import { z } from "zod";
import {
  BrandPageSchema,
  ClaimsLibrarySchema,
  type BrandPage,
  type ClaimsLibrary,
} from "../lib/schema";
import claimsJson from "./approved-claims.json";
import brandPageJson from "./brand-page-lumiprex.json";

export type SeedData = {
  library: ClaimsLibrary;
  brandPage: BrandPage;
};

export class SeedValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Seed data is invalid:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "SeedValidationError";
  }
}

function zodProblems(file: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const where = issue.path.length ? issue.path.join(".") : "(root)";
    return `${file}: ${where}: ${issue.message}`;
  });
}

/**
 * Validates raw seed data: each file against its schema, then the
 * cross-file references between them. Pure: no file or network access.
 */
export function validateSeed(rawClaims: unknown, rawBrandPage: unknown): SeedData {
  const libraryResult = ClaimsLibrarySchema.safeParse(rawClaims);
  const pageResult = BrandPageSchema.safeParse(rawBrandPage);

  const problems = [
    ...(libraryResult.success ? [] : zodProblems("approved-claims.json", libraryResult.error)),
    ...(pageResult.success ? [] : zodProblems("brand-page-lumiprex.json", pageResult.error)),
  ];
  if (!libraryResult.success || !pageResult.success) throw new SeedValidationError(problems);

  const library = libraryResult.data;
  const brandPage = pageResult.data;
  const claimsById = new Map(library.claims.map((c) => [c.claimId, c]));

  brandPage.sections.forEach((section, i) => {
    for (const id of section.claimIds) {
      if (!claimsById.has(id)) {
        problems.push(`brand-page-lumiprex.json: sections.${i}.claimIds: unknown claimId ${id}`);
      }
    }
  });

  const needsSafetyInfo = brandPage.sections
    .flatMap((s) => s.claimIds)
    .filter((id) => claimsById.get(id)?.requiresSafetyInfo);
  if (needsSafetyInfo.length > 0 && brandPage.safetyInfo === null) {
    problems.push(
      `brand-page-lumiprex.json: safetyInfo: required because the page references ${[...new Set(needsSafetyInfo)].join(", ")}`,
    );
  }

  if (brandPage.safetyInfo !== null && brandPage.safetyInfo !== library.safetyInfoTemplate) {
    problems.push(
      "brand-page-lumiprex.json: safetyInfo: must equal safetyInfoTemplate in approved-claims.json",
    );
  }

  if (problems.length > 0) throw new SeedValidationError(problems);
  return { library, brandPage };
}

/** Loads and validates the seed files in this folder. */
export function loadSeed(): SeedData {
  return validateSeed(claimsJson, brandPageJson);
}

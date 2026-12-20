import type { ClaimsLibrary } from "../schema";
import { loadSeed } from "../../seed/load";

/**
 * The approved-claims library, banned terms and safety-info template.
 *
 * Read from `seed/approved-claims.json` (validated by `seed/load.ts`), the
 * same file `npm run seed` imports into Contentful. Banned terms and the
 * template are not in the Contentful model, so the seed file is the single
 * source for both generation and the compliance check.
 */
let cached: ClaimsLibrary | undefined;

export function getClaimsLibrary(): ClaimsLibrary {
  cached ??= loadSeed().library;
  return cached;
}

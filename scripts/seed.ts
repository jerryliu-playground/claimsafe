/**
 * npm run seed — create/update the Contentful content model and import the
 * fictional seed data from seed/. Safe to run repeatedly: everything is
 * matched by a stable ID and updated in place, and unchanged items are skipped.
 */
import type { PlainClientAPI } from "contentful-management";
import { CONTENT_TYPES, CONTENT_TYPE_IDS } from "../lib/contentful/content-model";
import {
  createManagementClient,
  defaultLocale,
  describeContentfulError,
  getOrNull,
  isPublishedAndClean,
  isSubset,
  readManagementEnv,
  upsertEntry,
  type Outcome,
} from "../lib/contentful/management";
import { brandPageEntries, claimEntryId } from "../lib/contentful/page-entries";
import { loadSeed, SeedValidationError } from "../seed/load";

async function upsertContentType(client: PlainClientAPI, def: (typeof CONTENT_TYPES)[number]): Promise<Outcome> {
  const { id, ...body } = def;
  const existing = await getOrNull(() => client.contentType.get({ contentTypeId: id }));

  if (!existing) {
    const created = await client.contentType.createWithId({ contentTypeId: id }, body);
    await client.contentType.publish({ contentTypeId: id }, created);
    return "created";
  }

  const unchanged =
    isPublishedAndClean(existing.sys) &&
    existing.name === body.name &&
    existing.description === body.description &&
    existing.displayField === body.displayField &&
    isSubset(body.fields, existing.fields);
  if (unchanged) return "unchanged";

  const updated = await client.contentType.update({ contentTypeId: id }, { ...existing, ...body });
  await client.contentType.publish({ contentTypeId: id }, updated);
  return "updated";
}

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: rely on variables already in the environment.
  }

  const env = readManagementEnv(process.env);
  if (!env.ok) throw new Error(`Missing environment variables: ${env.missing.join(", ")}. See .env.example.`);

  // Validate seed data before touching Contentful.
  const { library, brandPage } = loadSeed();

  const client = createManagementClient(env.env);
  const locale = await defaultLocale(client);

  console.log(
    `Seeding space ${env.env.CONTENTFUL_SPACE_ID}, environment ${env.env.CONTENTFUL_ENVIRONMENT}, locale ${locale}\n`,
  );
  const report = (kind: string, id: string, outcome: Outcome) =>
    console.log(`  ${outcome.padEnd(9)} ${kind.padEnd(15)} ${id}`);

  for (const def of CONTENT_TYPES) {
    report("content type", def.id, await upsertContentType(client, def));
  }

  // Claims first, then sections that link to them, then the page that links to sections.
  for (const claim of library.claims) {
    const id = claimEntryId(claim.claimId);
    report("approvedClaim", id, await upsertEntry(client, CONTENT_TYPE_IDS.approvedClaim, id, claim, locale));
  }

  // Same mapping as the editor's publish action (content-addressed section IDs).
  const entries = brandPageEntries(brandPage);
  for (const section of entries.sections) {
    report("contentSection", section.id, await upsertEntry(client, CONTENT_TYPE_IDS.contentSection, section.id, section.values, locale));
  }
  report("brandPage", entries.page.id, await upsertEntry(client, CONTENT_TYPE_IDS.brandPage, entries.page.id, entries.page.values, locale));

  console.log("\nDone. All entries are published.");
}

main().catch((err: unknown) => {
  if (err instanceof SeedValidationError) {
    console.error(err.message);
  } else if (err instanceof Error) {
    console.error(`Seed failed: ${describeContentfulError(err)}`);
    if (err.name === "OrganizationAccessGrantRequired") {
      console.error("The management token is valid but not granted access to the space's organization. Grant it in Contentful, then retry.");
    }
  } else {
    console.error("Seed failed:", err);
  }
  process.exit(1);
});

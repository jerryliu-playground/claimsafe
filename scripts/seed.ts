/**
 * npm run seed — create/update the Contentful content model and import the
 * fictional seed data from seed/. Safe to run repeatedly: everything is
 * matched by a stable ID and updated in place, and unchanged items are skipped.
 */
import { createClient, type PlainClientAPI } from "contentful-management";
import { z } from "zod";
import { CONTENT_TYPES, CONTENT_TYPE_IDS } from "../lib/contentful/content-model";
import { loadSeed, SeedValidationError } from "../seed/load";

const EnvSchema = z.object({
  CONTENTFUL_SPACE_ID: z.string().min(1),
  CONTENTFUL_ENVIRONMENT: z.string().min(1),
  CONTENTFUL_MANAGEMENT_TOKEN: z.string().min(1),
});

type Link = { sys: { type: "Link"; linkType: "Entry"; id: string } };
const link = (id: string): Link => ({ sys: { type: "Link", linkType: "Entry", id } });

type Sys = { version: number; publishedVersion?: number };
type Outcome = "created" | "updated" | "unchanged";

/** Published, with no draft changes since. */
const isPublishedAndClean = (sys: Sys) =>
  sys.publishedVersion !== undefined && sys.version === sys.publishedVersion + 1;

/** True if every key in `wanted` has the same value in `actual` (extra keys in `actual` are ignored). */
function isSubset(wanted: unknown, actual: unknown): boolean {
  if (Array.isArray(wanted)) {
    return (
      Array.isArray(actual) &&
      wanted.length === actual.length &&
      wanted.every((w, i) => isSubset(w, actual[i]))
    );
  }
  if (wanted !== null && typeof wanted === "object") {
    if (actual === null || typeof actual !== "object") return false;
    return Object.entries(wanted).every(([k, w]) => isSubset(w, (actual as Record<string, unknown>)[k]));
  }
  return wanted === actual;
}

function isNotFound(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.name === "NotFound" || /"status":\s*404/.test(err.message);
}

async function getOrNull<T>(fetch: () => Promise<T>): Promise<T | null> {
  try {
    return await fetch();
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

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

async function upsertEntry(
  client: PlainClientAPI,
  contentTypeId: string,
  entryId: string,
  values: Record<string, unknown>,
  locale: string,
): Promise<Outcome> {
  const fields = Object.fromEntries(
    Object.entries(values)
      .filter(([, v]) => v !== null && v !== undefined)
      .map(([k, v]) => [k, { [locale]: v }]),
  );
  const existing = await getOrNull(() => client.entry.get({ entryId }));

  if (!existing) {
    const created = await client.entry.createWithId({ entryId, contentTypeId }, { fields });
    await client.entry.publish({ entryId }, created);
    return "created";
  }

  if (existing.sys.contentType.sys.id !== contentTypeId) {
    throw new Error(`Entry ${entryId} exists but is a ${existing.sys.contentType.sys.id}, not a ${contentTypeId}`);
  }

  // Compare both ways so a field removed from the seed data counts as a change.
  const unchanged =
    isPublishedAndClean(existing.sys) &&
    isSubset(fields, existing.fields) &&
    Object.keys(existing.fields).every((k) => k in fields);
  if (unchanged) return "unchanged";

  const updated = await client.entry.update({ entryId }, { ...existing, fields });
  await client.entry.publish({ entryId }, updated);
  return "updated";
}

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: rely on variables already in the environment.
  }

  const env = EnvSchema.safeParse(process.env);
  if (!env.success) {
    const missing = env.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Missing environment variables: ${missing}. See .env.example.`);
  }

  // Validate seed data before touching Contentful.
  const { library, brandPage } = loadSeed();

  const client = createClient(
    { accessToken: env.data.CONTENTFUL_MANAGEMENT_TOKEN },
    {
      type: "plain",
      defaults: { spaceId: env.data.CONTENTFUL_SPACE_ID, environmentId: env.data.CONTENTFUL_ENVIRONMENT },
    },
  );

  const locales = await client.locale.getMany({});
  const locale = locales.items.find((l) => l.default)?.code;
  if (!locale) throw new Error("Could not find the default locale of the Contentful environment.");

  console.log(
    `Seeding space ${env.data.CONTENTFUL_SPACE_ID}, environment ${env.data.CONTENTFUL_ENVIRONMENT}, locale ${locale}\n`,
  );
  const report = (kind: string, id: string, outcome: Outcome) =>
    console.log(`  ${outcome.padEnd(9)} ${kind.padEnd(15)} ${id}`);

  for (const def of CONTENT_TYPES) {
    report("content type", def.id, await upsertContentType(client, def));
  }

  // Claims first, then sections that link to them, then the page that links to sections.
  for (const claim of library.claims) {
    const id = `claim-${claim.claimId}`;
    report("approvedClaim", id, await upsertEntry(client, CONTENT_TYPE_IDS.approvedClaim, id, claim, locale));
  }

  const sectionIds: string[] = [];
  for (const [i, section] of brandPage.sections.entries()) {
    const id = `section-${brandPage.slug}-${i + 1}`;
    sectionIds.push(id);
    const values = {
      heading: section.heading,
      body: section.body,
      claimIds: section.claimIds.map((c) => link(`claim-${c}`)),
    };
    report("contentSection", id, await upsertEntry(client, CONTENT_TYPE_IDS.contentSection, id, values, locale));
  }

  const pageId = `page-${brandPage.slug}`;
  const pageValues = {
    title: brandPage.title,
    slug: brandPage.slug,
    sections: sectionIds.map(link),
    safetyInfo: brandPage.safetyInfo,
    status: brandPage.status,
  };
  report("brandPage", pageId, await upsertEntry(client, CONTENT_TYPE_IDS.brandPage, pageId, pageValues, locale));

  console.log("\nDone. All entries are published.");
}

main().catch((err: unknown) => {
  if (err instanceof SeedValidationError) {
    console.error(err.message);
  } else if (err instanceof Error) {
    // SDK errors carry a JSON message that includes request headers; print only the useful parts.
    let detail = err.message;
    try {
      const parsed = JSON.parse(err.message) as { status?: number; message?: string; details?: unknown; request?: { method?: string; url?: string } };
      detail = [
        parsed.status && `HTTP ${parsed.status}`,
        parsed.request && `${parsed.request.method?.toUpperCase()} ${parsed.request.url}`,
        parsed.message,
        parsed.details && Object.keys(parsed.details).length > 0 && JSON.stringify(parsed.details),
      ]
        .filter(Boolean)
        .join(" — ");
    } catch {
      // Not a JSON message; print as is.
    }
    console.error(`Seed failed: ${err.name}: ${detail}`);
    if (err.name === "OrganizationAccessGrantRequired") {
      console.error("The management token is valid but not granted access to the space's organization. Grant it in Contentful, then retry.");
    }
  } else {
    console.error("Seed failed:", err);
  }
  process.exit(1);
});

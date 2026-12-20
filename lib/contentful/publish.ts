import "server-only";
import type { BrandPage } from "../schema";
import { CONTENT_TYPE_IDS } from "./content-model";
import { createManagementClient, defaultLocale, describeContentfulError, readManagementEnv, upsertEntry, type Outcome } from "./management";
import { brandPageEntries } from "./page-entries";

export type PublishResult =
  | { ok: true; outcomes: { id: string; outcome: Outcome }[] }
  | { ok: false; error: string };

/**
 * Writes an approved brand page to Contentful and publishes it. Server-only:
 * it uses the Management token. Sections go first (content-addressed IDs, so
 * existing live sections are never overwritten); the page entry is switched
 * last, so a failure leaves the live page exactly as it was.
 */
export async function publishBrandPage(page: BrandPage): Promise<PublishResult> {
  const env = readManagementEnv(process.env);
  if (!env.ok) return { ok: false, error: "Publishing is not configured on this server." };

  try {
    const client = createManagementClient(env.env);
    const locale = await defaultLocale(client);
    const entries = brandPageEntries(page);
    const outcomes: { id: string; outcome: Outcome }[] = [];
    for (const section of entries.sections) {
      outcomes.push({
        id: section.id,
        outcome: await upsertEntry(client, CONTENT_TYPE_IDS.contentSection, section.id, section.values, locale),
      });
    }
    outcomes.push({
      id: entries.page.id,
      outcome: await upsertEntry(client, CONTENT_TYPE_IDS.brandPage, entries.page.id, entries.page.values, locale),
    });
    return { ok: true, outcomes };
  } catch (err) {
    const detail = describeContentfulError(err);
    console.error(`[publish] ${detail}`);
    return { ok: false, error: `Contentful rejected the publish (${detail}). The live page was not changed.` };
  }
}

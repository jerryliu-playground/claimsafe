import { createHash } from "node:crypto";
import type { BrandPage, Draft } from "../schema";

/**
 * Pure mapping from copy to Contentful entries, shared by `npm run seed` and
 * the editor's publish action, so both write the same shape.
 */

export type Link = { sys: { type: "Link"; linkType: "Entry"; id: string } };
export const link = (id: string): Link => ({ sys: { type: "Link", linkType: "Entry", id } });

export const claimEntryId = (claimId: string) => `claim-${claimId}`;
export const pageEntryId = (slug: string) => `page-${slug}`;

/**
 * Section IDs are content-addressed: the same section always gets the same
 * ID, and new copy gets new IDs. Publishing writes the new sections first and
 * switches the page's links last, so readers never see a page that mixes old
 * and new sections.
 */
export function sectionEntryId(slug: string, section: BrandPage["sections"][number]): string {
  const hash = createHash("sha256")
    .update(JSON.stringify([section.heading, section.body, section.claimIds]))
    .digest("hex")
    .slice(0, 12);
  return `section-${slug}-${hash}`;
}

export type EntryWrite = { id: string; values: Record<string, unknown> };

/** Section entries (write first), then the page entry (write last). */
export function brandPageEntries(page: BrandPage): { sections: EntryWrite[]; page: EntryWrite } {
  const sections = page.sections.map((section) => ({
    id: sectionEntryId(page.slug, section),
    values: { heading: section.heading, body: section.body, claimIds: section.claimIds.map((c) => link(claimEntryId(c))) },
  }));
  return {
    sections,
    page: {
      id: pageEntryId(page.slug),
      values: {
        title: page.title,
        slug: page.slug,
        sections: sections.map((s) => link(s.id)),
        safetyInfo: page.safetyInfo,
        status: page.status,
      },
    },
  };
}

/**
 * Approved draft → brand page: each section's sentences joined with spaces,
 * and the unique claims they rely on, in order.
 */
export function draftToBrandPage(draft: Draft, slug: string): BrandPage {
  return {
    title: draft.title,
    slug,
    sections: draft.sections.map((section) => ({
      heading: section.heading,
      body: section.sentences.map((s) => s.text).join(" "),
      claimIds: [...new Set(section.sentences.flatMap((s) => (s.claimId ? [s.claimId] : [])))],
    })),
    safetyInfo: draft.safetyInfo && draft.safetyInfo.trim() ? draft.safetyInfo : null,
    status: "published",
  };
}

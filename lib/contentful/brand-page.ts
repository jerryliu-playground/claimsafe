import { z } from "zod";
import { BrandPageSchema, type BrandPage } from "../schema/brand-page";
import { CONTENT_TYPE_IDS } from "./content-model";

/**
 * Maps a raw Contentful Delivery API response (entries query with
 * `include` >= 2) to a validated BrandPage. Pure: no network, safe to unit
 * test and to import anywhere.
 */

const LinkSchema = z.object({
  sys: z.object({ type: z.literal("Link"), linkType: z.literal("Entry"), id: z.string() }),
});

const RawEntrySchema = z.object({
  sys: z.object({
    id: z.string(),
    type: z.literal("Entry"),
    contentType: z.object({ sys: z.object({ id: z.string() }) }),
  }),
  fields: z.record(z.string(), z.unknown()),
});
type RawEntry = z.infer<typeof RawEntrySchema>;

const DeliveryResponseSchema = z.object({
  items: z.array(RawEntrySchema),
  includes: z.object({ Entry: z.array(RawEntrySchema).optional() }).optional(),
});

const RawPageFieldsSchema = z.object({
  title: z.unknown(),
  slug: z.unknown(),
  sections: z.array(LinkSchema).optional(),
  safetyInfo: z.unknown().optional(),
  status: z.unknown(),
});

const RawSectionFieldsSchema = z.object({
  heading: z.unknown(),
  body: z.unknown(),
  claimIds: z.array(LinkSchema).optional(),
});

export type BrandPageResult =
  | { ok: true; page: BrandPage }
  | { ok: false; code: "NOT_FOUND" }
  | { ok: false; code: "INVALID"; problems: string[] };

const issuesOf = (where: string, error: z.ZodError) =>
  error.issues.map((i) => `${where}${i.path.length ? "." + i.path.join(".") : ""}: ${i.message}`);

export function mapBrandPageResponse(raw: unknown): BrandPageResult {
  const response = DeliveryResponseSchema.safeParse(raw);
  if (!response.success) return { ok: false, code: "INVALID", problems: issuesOf("response", response.error) };

  const [pageEntry] = response.data.items;
  if (!pageEntry) return { ok: false, code: "NOT_FOUND" };

  const problems: string[] = [];
  const included = new Map((response.data.includes?.Entry ?? []).map((e) => [e.sys.id, e]));

  const resolve = (linkId: string, contentType: string, where: string): RawEntry | null => {
    const entry = included.get(linkId);
    if (!entry) {
      problems.push(`${where}: linked entry ${linkId} is missing (unpublished or deleted?)`);
      return null;
    }
    if (entry.sys.contentType.sys.id !== contentType) {
      problems.push(`${where}: entry ${linkId} is a ${entry.sys.contentType.sys.id}, expected ${contentType}`);
      return null;
    }
    return entry;
  };

  const pageFields = RawPageFieldsSchema.safeParse(pageEntry.fields);
  if (!pageFields.success) return { ok: false, code: "INVALID", problems: issuesOf("page", pageFields.error) };

  const sections = (pageFields.data.sections ?? []).flatMap((link, i) => {
    const where = `page.sections.${i}`;
    const entry = resolve(link.sys.id, CONTENT_TYPE_IDS.contentSection, where);
    if (!entry) return [];
    const fields = RawSectionFieldsSchema.safeParse(entry.fields);
    if (!fields.success) {
      problems.push(...issuesOf(where, fields.error));
      return [];
    }
    const claimIds = (fields.data.claimIds ?? []).map((claimLink, j) => {
      const claim = resolve(claimLink.sys.id, CONTENT_TYPE_IDS.approvedClaim, `${where}.claimIds.${j}`);
      return claim?.fields.claimId;
    });
    return [{ heading: fields.data.heading, body: fields.data.body, claimIds }];
  });

  if (problems.length > 0) return { ok: false, code: "INVALID", problems };

  const page = BrandPageSchema.safeParse({
    title: pageFields.data.title,
    slug: pageFields.data.slug,
    sections,
    safetyInfo: pageFields.data.safetyInfo ?? null,
    status: pageFields.data.status,
  });
  if (!page.success) return { ok: false, code: "INVALID", problems: issuesOf("page", page.error) };

  return { ok: true, page: page.data };
}

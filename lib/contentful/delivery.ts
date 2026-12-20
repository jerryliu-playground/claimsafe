import "server-only";
import { cacheLife } from "next/cache";
import { mapBrandPageResponse, type BrandPageResult } from "./brand-page";
import { CONTENT_TYPE_IDS } from "./content-model";

/**
 * Contentful Delivery API client (published content only). Server-only: the
 * delivery token must never reach the browser.
 */

function deliveryConfig() {
  // Read each variable by name so Next.js can include them in the cache key.
  const spaceId = process.env.CONTENTFUL_SPACE_ID;
  const environment = process.env.CONTENTFUL_ENVIRONMENT || "master";
  const token = process.env.CONTENTFUL_DELIVERY_TOKEN;
  const missing = [!spaceId && "CONTENTFUL_SPACE_ID", !token && "CONTENTFUL_DELIVERY_TOKEN"].filter(Boolean);
  if (!spaceId || !token) {
    throw new Error(
      `Missing environment variable(s): ${missing.join(", ")} (VERCEL_ENV=${process.env.VERCEL_ENV ?? "unset"}). See .env.example.`,
    );
  }
  return { spaceId, environment, token };
}

/**
 * Fetches one brand page by slug, with its sections and their claims.
 *
 * Expected outcomes (not found, invalid data) come back as a result value,
 * because errors thrown out of a "use cache" function lose their type.
 * Network and HTTP failures throw, so a transient outage is not cached.
 */
export async function getBrandPage(slug: string): Promise<BrandPageResult> {
  "use cache";
  cacheLife("minutes"); // Contentful edits show up within about a minute.

  const { spaceId, environment, token } = deliveryConfig();
  const params = new URLSearchParams({
    content_type: CONTENT_TYPE_IDS.brandPage,
    "fields.slug": slug,
    include: "2", // page -> sections -> claims
    limit: "1",
  });
  const url = `https://cdn.contentful.com/spaces/${encodeURIComponent(spaceId)}/environments/${encodeURIComponent(environment)}/entries?${params}`;

  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    throw new Error(`Contentful Delivery API returned HTTP ${res.status} for brand page "${slug}"`);
  }
  return mapBrandPageResponse(await res.json());
}

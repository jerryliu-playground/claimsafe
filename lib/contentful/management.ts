import { createClient, type PlainClientAPI } from "contentful-management";
import { z } from "zod";

/**
 * Contentful Management API helpers (plain client, v12), shared by
 * `npm run seed` and the publish action. No "server-only" here, because the
 * seed script runs outside Next; the editor reaches it only through
 * `publish.ts`, which is server-only. Never import this from a client file.
 */

export type Outcome = "created" | "updated" | "unchanged";

const ManagementEnvSchema = z.object({
  CONTENTFUL_SPACE_ID: z.string().min(1),
  CONTENTFUL_ENVIRONMENT: z.string().min(1).default("master"),
  CONTENTFUL_MANAGEMENT_TOKEN: z.string().min(1),
});

export type ManagementEnv = z.infer<typeof ManagementEnvSchema>;

export function readManagementEnv(env: Record<string, string | undefined>): { ok: true; env: ManagementEnv } | { ok: false; missing: string[] } {
  const parsed = ManagementEnvSchema.safeParse({
    CONTENTFUL_SPACE_ID: env.CONTENTFUL_SPACE_ID,
    CONTENTFUL_ENVIRONMENT: env.CONTENTFUL_ENVIRONMENT || undefined,
    CONTENTFUL_MANAGEMENT_TOKEN: env.CONTENTFUL_MANAGEMENT_TOKEN,
  });
  return parsed.success ? { ok: true, env: parsed.data } : { ok: false, missing: parsed.error.issues.map((i) => i.path.join(".")) };
}

export function createManagementClient(env: ManagementEnv): PlainClientAPI {
  return createClient(
    { accessToken: env.CONTENTFUL_MANAGEMENT_TOKEN },
    { type: "plain", defaults: { spaceId: env.CONTENTFUL_SPACE_ID, environmentId: env.CONTENTFUL_ENVIRONMENT } },
  );
}

export async function defaultLocale(client: PlainClientAPI): Promise<string> {
  const locales = await client.locale.getMany({});
  const locale = locales.items.find((l) => l.default)?.code;
  if (!locale) throw new Error("Could not find the default locale of the Contentful environment.");
  return locale;
}

type Sys = { version: number; publishedVersion?: number };

/** Published, with no draft changes since. */
export const isPublishedAndClean = (sys: Sys) =>
  sys.publishedVersion !== undefined && sys.version === sys.publishedVersion + 1;

/** True if every key in `wanted` has the same value in `actual` (extra keys in `actual` are ignored). */
export function isSubset(wanted: unknown, actual: unknown): boolean {
  if (Array.isArray(wanted)) {
    return Array.isArray(actual) && wanted.length === actual.length && wanted.every((w, i) => isSubset(w, actual[i]));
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

export async function getOrNull<T>(fetch: () => Promise<T>): Promise<T | null> {
  try {
    return await fetch();
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** Creates or updates an entry by stable ID, then publishes it. Skips it if nothing changed. */
export async function upsertEntry(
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

  // Compare both ways so a field removed from the values counts as a change.
  const unchanged =
    isPublishedAndClean(existing.sys) &&
    isSubset(fields, existing.fields) &&
    Object.keys(existing.fields).every((k) => k in fields);
  if (unchanged) return "unchanged";

  const updated = await client.entry.update({ entryId }, { ...existing, fields });
  await client.entry.publish({ entryId }, updated);
  return "updated";
}

/**
 * A log- and UI-safe description of a Management API error: name, status,
 * method + path and message. SDK errors carry a JSON message that includes
 * request headers (with part of the token), so never show them raw.
 */
export function describeContentfulError(err: unknown): string {
  if (!(err instanceof Error)) return "Unknown error";
  let detail = err.message;
  try {
    const parsed = JSON.parse(err.message) as {
      status?: number;
      message?: string;
      details?: unknown;
      request?: { method?: string; url?: string };
    };
    detail = [
      parsed.status && `HTTP ${parsed.status}`,
      parsed.request && `${parsed.request.method?.toUpperCase()} ${parsed.request.url}`,
      parsed.message,
      parsed.details && typeof parsed.details === "object" && Object.keys(parsed.details).length > 0 && JSON.stringify(parsed.details),
    ]
      .filter(Boolean)
      .join(" — ");
  } catch {
    // Not a JSON message; use it as is.
  }
  return `${err.name}: ${detail}`;
}

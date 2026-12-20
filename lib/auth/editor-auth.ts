import { createHash, timingSafeEqual } from "node:crypto";

/**
 * HTTP Basic auth for the internal editor (SPEC §7 Day 2, item 1).
 *
 * `EDITOR_BASIC_AUTH` holds `user:password`. If it is unset, the editor is
 * open in development and hidden (404) in production. A malformed value
 * fails closed. Checked in `proxy.ts` and again in every editor endpoint,
 * because proxy alone is only an optimistic check.
 */

export type EditorAuthResult = "ok" | "unauthorized" | "disabled";

export const EDITOR_AUTH_REALM = "ClaimSafe editor";

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();

/** Constant-time string comparison (via fixed-length digests). */
function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

function isValidCredentials(value: string): boolean {
  const colon = value.indexOf(":");
  return colon > 0 && colon < value.length - 1;
}

function decodeBasic(authorization: string | null): string | null {
  const match = authorization?.match(/^Basic\s+([A-Za-z0-9+/=]+)\s*$/i);
  if (!match) return null;
  try {
    return Buffer.from(match[1], "base64").toString("utf8");
  } catch {
    return null;
  }
}

export function checkEditorAuth(
  authorization: string | null,
  config: { credentials: string | undefined; production: boolean },
): EditorAuthResult {
  const { credentials, production } = config;
  if (!credentials) return production ? "disabled" : "ok";
  if (!isValidCredentials(credentials)) return "disabled";
  const supplied = decodeBasic(authorization);
  return supplied !== null && safeEqual(supplied, credentials) ? "ok" : "unauthorized";
}

/** The response for a denied request, or null when the request may proceed. */
export function editorAuthResponse(result: EditorAuthResult): Response | null {
  if (result === "ok") return null;
  if (result === "disabled") return new Response("Not found", { status: 404 });
  return new Response("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": `Basic realm="${EDITOR_AUTH_REALM}", charset="UTF-8"` },
  });
}

/** Reads the environment; use in proxy, route handlers and Server Actions. */
export function guardEditorRequest(headers: Headers): Response | null {
  return editorAuthResponse(
    checkEditorAuth(headers.get("authorization"), {
      credentials: process.env.EDITOR_BASIC_AUTH,
      production: process.env.NODE_ENV === "production",
    }),
  );
}

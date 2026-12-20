"use server";

import { headers } from "next/headers";
import { guardEditorRequest } from "@/lib/auth/editor-auth";
import { guardedPublish, type PublishResponse } from "@/lib/approval/publish-guard";
import { checkDraft, type CheckResult } from "@/lib/compliance/check";
import { publishBrandPage } from "@/lib/contentful/publish";

/*
 * Server Actions are reachable by direct POST, so each one checks the editor
 * auth itself, not only proxy.ts.
 */

/** Runs the full compliance check on the server. */
export async function checkDraftAction(draft: unknown): Promise<CheckResult> {
  if (guardEditorRequest(await headers())) return { ok: false, error: "Not authorized." };
  return checkDraft(draft);
}

/**
 * Re-checks the draft on the server and publishes it to Contentful only if
 * the server's own findings allow it. Takes only `{ draft, dismissals }`.
 */
export async function publishDraftAction(input: unknown): Promise<PublishResponse> {
  if (guardEditorRequest(await headers())) return { ok: false, code: "INVALID", error: "Not authorized." };
  return guardedPublish(input, { check: checkDraft, publish: publishBrandPage });
}

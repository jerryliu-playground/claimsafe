"use server";

import { headers } from "next/headers";
import { guardEditorRequest } from "@/lib/auth/editor-auth";
import { checkDraft, type CheckResult } from "@/lib/compliance/check";

/**
 * Runs the full compliance check on the server. Server Actions are reachable
 * by direct POST, so the editor auth is checked here too, not only in proxy.
 */
export async function checkDraftAction(draft: unknown): Promise<CheckResult> {
  if (guardEditorRequest(await headers())) return { ok: false, error: "Not authorized." };
  return checkDraft(draft);
}

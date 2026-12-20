import { createTextStreamResponse, toTextStream } from "ai";
import { guardEditorRequest } from "@/lib/auth/editor-auth";
import { streamDraft } from "@/lib/generate/draft";
import { isModelConfigured } from "@/lib/generate/model";
import { BriefSchema } from "@/lib/schema";

/** Generation streams for ~10–40 s; leave headroom. */
export const maxDuration = 60;

/**
 * POST a brief (JSON), get the draft back as a streamed JSON text, read by
 * `useObject` in the editor. The body is validated with BriefSchema; only
 * the brief's fields reach the prompt.
 */
export async function POST(request: Request) {
  const denied = guardEditorRequest(request.headers);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "The request body must be JSON." }, { status: 400 });
  }

  const brief = BriefSchema.safeParse(body);
  if (!brief.success) {
    const issues = brief.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    return Response.json({ error: "The brief is invalid.", issues }, { status: 400 });
  }

  if (!isModelConfigured()) {
    return Response.json({ error: "Generation is not configured on this server." }, { status: 503 });
  }

  const result = streamDraft(brief.data, { abortSignal: request.signal });
  return createTextStreamResponse({ stream: toTextStream({ stream: result.stream }) });
}

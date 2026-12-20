import type { NextRequest } from "next/server";
import { guardEditorRequest } from "./lib/auth/editor-auth";

/**
 * Basic auth in front of the internal editor and its API. The route
 * handlers and Server Actions check again: proxy is not the only gate.
 */
export function proxy(request: NextRequest) {
  return guardEditorRequest(request.headers) ?? undefined;
}

export const config = {
  matcher: ["/editor/:path*", "/api/:path*"],
};

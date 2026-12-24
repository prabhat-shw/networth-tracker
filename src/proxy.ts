import { type NextRequest, NextResponse } from "next/server";
import { pageCsp } from "@/lib/security-headers";

/**
 * Gives each page request its own CSP nonce (ADR-0122). Next reads the nonce from the
 * request's policy while rendering, so every page is rendered per request (`app/layout.tsx`).
 * Scripts and API replies get their fixed policy from `next.config.ts` instead.
 */
export function proxy(request: NextRequest) {
  const nonce = btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
  );
  const csp = pageCsp(nonce, process.env.NODE_ENV === "development");
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

// `/sw.js` sends its own policy (ADR-0131).
export const config = { matcher: "/((?!api/|_next/static/|sw\\.js$).*)" };

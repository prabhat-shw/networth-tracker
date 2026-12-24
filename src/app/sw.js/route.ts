import { SW_CSP } from "@/lib/security-headers";
import { serviceWorkerSource } from "@/lib/service-worker";
import { BUILD } from "@/lib/version";

/**
 * The service worker (ADR-0131). Its source names the build, so each deploy is a new worker,
 * and `no-cache` makes the browser check for one on every visit.
 */
export function GET() {
  return new Response(serviceWorkerSource(`${BUILD.sha}-${BUILD.builtAt}`), {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "no-cache",
      "content-security-policy": SW_CSP,
    },
  });
}

# ADR-0122 — Content-Security-Policy and security headers

**Status:** Accepted · 2026-12-15 · issue #291 · supports [ADR-0001](0001-zero-knowledge-architecture.md), changes the headers in [ADR-0006](0006-deployment-topology.md)'s Caddy

## Context

`SECURITY.md` names a strict CSP as the control against a malicious dependency sending data
out, but nothing sent one. Caddy added a few other headers at home; staging and E2E had none.

## Decision

1. **The app sends every header** (`src/lib/security-headers.ts`), so home, staging and E2E
   are the same. Caddy's header block is removed, which also avoids sending them twice.
2. **Pages get a nonce policy from `src/proxy.ts`.** Next's inline bootstrap scripts change
   per page and build, so a fixed hash list can't cover them, and its hash support (SRI) is
   experimental. A nonce needs a render per request: the root layout awaits `connection()`.
   The pages are empty shells, so this costs little.
3. **No `'strict-dynamic'`**, although Next's guide suggests it. It lets a script we already
   run load code from any origin, which is the attack this policy is for. `'self'` covers
   Next's chunks.
4. **Scripts and API replies get `default-src 'none'; script-src 'self'`** from
   `next.config.ts`. A worker obeys its own script's response, not the page's policy, so
   without this the import worker, which holds the statement, could call any origin.
5. **Zod runs `jitless`** in the page (`instrumentation-client.ts`) and the import worker. Its
   `new Function` probe is blocked anyway, but would report a violation on every load.
6. **Other headers:** HSTS, `nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options`,
   COOP and CORP `same-origin`, DNS prefetch off, and a `Permissions-Policy` denying the
   camera, microphone, location, payment, USB and screen capture.

## Exceptions, each with its reason

| Where | Allowed | Why |
| --- | --- | --- |
| Pages | `'nonce-…'` scripts | Next's inline bootstrap; random per request |
| Pages | `'wasm-unsafe-eval'` | Argon2id (`hash-wasm`) compiles WebAssembly; `eval` stays blocked |
| `next dev` only | `'unsafe-eval'`, inline styles, no policy on scripts | React's and the dev server's tooling |
| Guide screenshots only | `bypassCSP` in Playwright | The shots inject styles to hide the test probe and the caret |

Inline styles need no exception: React and Recharts set them through the DOM API, which a CSP
doesn't govern. Next's built-in 404 does use them, so `not-found.tsx` replaces it.

## Consequences

- A CSP can't stop a script from **navigating** the page to another site with data in the
  address. That remains an accepted risk, along with the lockfile and `osv-scanner` controls.
- Every page is now rendered on the server per request and is never cached by a CDN.
- A new inline style in server-rendered HTML, a third-party asset, or a `blob:` worker will
  be blocked. `e2e/csp.spec.ts` checks the blocking, and `expectNoLeaks` fails any
  acceptance spec in which the app broke its own policy. Page consoles don't report a
  worker's violations, so a blocked worker shows up as a failed import instead.

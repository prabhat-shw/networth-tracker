# ADR-0096 — Next.js 16.4.5 for the build's security advisories

**Status:** Accepted · 2026-12-09 · issue #237 · follows #142 (16.4.2)

## Context

During #231, `next build` once stopped with `SecurityFatalError`: "Installed Next.js version
16.4.2 is affected by a known security vulnerability". A retried build passed. `pnpm audit
--prod` lists seven moderate Next.js advisories, all `<=16.4.4`, all patched in `16.4.5`:

| Advisory | Summary | Applies to us? |
| --- | --- | --- |
| GHSA-pc58-hwjq-p385 | Cross-client response injection when a self-hosted app forwards fetched responses | Low: production is self-hosted, but routes serve stored data (price universes are DB snapshots), not forwarded fetches |
| GHSA-f3mh-rxg3-f5g2 | HttpOnly cookie exposed via an internal header on Edge runtime routes | No: no Edge runtime routes |
| GHSA-7qx7-33qx-rqx2 | SVG rejection bypass in image optimisation | No: `next/image` is not used |
| GHSA-rhh4-g77r-r9qj, GHSA-mfr8-8qww-v76h, GHSA-vc7v-qv4w-wrv8, GHSA-vvgp-ww4w-46vf | `use cache` / Cache Components leaks and poisoning | No: we use neither |

None clearly reaches our client-rendered shell today (no Edge routes, `next/image`, `use cache`
or response-forwarding handlers in `src/`). But one new route could change that, and "work out
which advisory touches which code path" is not a review we want to redo on every release.

**Why the block was flaky:** `next/dist/lib/upgrade/nudge.js` (16.4.x) checks the registry at
build time. On the first hit it writes a receipt to `.next/cache/next-agentic-upgrade-retries/`
and fails. A retry within five minutes finds the receipt and is let through. The block is a
nudge, not a gate. Our gate stays `pnpm audit` plus this policy.

## Decision

1. **Pin `next` to `16.4.5`**: the lowest version that closes all seven advisories. This is a
   patch bump with no documented breaking changes and needs no code changes. The pin stays
   exact (no caret), as in #142.
2. **Patch, don't jump.** `16.5.x` is available but is a minor release with its own surface. We
   move to it in a normal feature PR, not a security patch.
3. **Upgrade only Next.js.** The lockfile also re-resolves Next's own subtree (sharp/`@img`,
   `@swc/helpers` → tslib, postcss → source-map-js, browserslist data). The other moderate
   audit findings (nodemailer, esbuild via drizzle-kit, Vitest 5.0.2 internals) are
   out of scope here and are left for a follow-up issue.
4. **Policy for future Next.js advisories:** if `next build` or `pnpm audit` reports one,
   upgrade to the lowest patched version in the same minor in its own `chore(deps)` PR
   (`area:security`, owner approval), even when triage suggests it does not apply.

## Consequences

- No Next.js advisories remain in `pnpm audit --prod`.
- Do not run `next upgrade --agent=…` when the nudge appears. Pin the exact patched version
  with `pnpm up next@<x.y.z>` so the lockfile diff stays reviewable.
- **The fix changes our price route.** 16.4.5 drops a route handler's own `Content-Encoding`
  (and `Content-Length`/`Transfer-Encoding`) headers. `serveUniverse` sent the stored gzip
  with `Content-Encoding: gzip`, so clients got raw gzip they couldn't parse (caught by the
  M4 E2E). It now always sends the gunzipped JSON; Next's `compress` (on by default) and
  Vercel's edge gzip it in transit. Same bytes per caller, same ETag; a little CPU per miss.

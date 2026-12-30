# ADR-0131 — A service worker that loads the app offline

**Status:** Accepted, §3 amended by #364, §1–3 by #365, §1 by #368 (ADR-0133) · **Date:** 2026-12-24 · **Issue:** #353

## Context

Records are kept on the device, but the page itself comes from the home server. With the server
off, an installed app (ADR-0130) shows the browser's offline error. ADR-0009 planned for a service
worker and said updates would surface through the update banner. Unlocking offline also needs the
session, vault and household key without the server: that is #355, not this decision.

## Decision

1. **One worker, `/sw.js`, scope `/`, this origin only.** A request to any other origin, any
   non-GET and any `/api/` path is not touched: the browser handles it as if there were no
   worker. The rule is one pure function (`cacheRule` in `src/lib/service-worker.ts`),
   unit-tested and copied into the worker's source. **Router data** (`RSC` header) goes to the
   network first and a live answer is never kept. A failure, or no answer in 3 s, gets the
   screen's copy from install ([ADR-0133](0133-offline-screen-changes.md)); with no copy, or for a prefetch, a quick network error, so
   Next falls back to a full load of the page, which the worker answers (#365).
2. **What is cached:** every screen (`SCREENS`), fetched when the worker installs with the
   `/_next/static/` files its HTML names (`assetsIn`), best effort (#365); pages opened since,
   `/_next/static/*` and the app's own public files (icons, manifest). Never an API answer: household records, the vault, sessions and prices all
   come from `/api/` and stay out. Pages hold no household data: the app is client-rendered and
   decrypts on the device (CLAUDE.md), and the E2E checks the cache for `/api/` answers.
3. **Pages are network first.** Online, every page is fresh, with a fresh CSP nonce (ADR-0122).
   Only when the network fails does the worker answer with the copy it kept, *with the headers it
   came with*, so its CSP nonce still matches its own inline scripts. A nonce replayed offline is
   only as strong as the page it came in: that page is the same app shell, served by us.
   **Time limit (#364):** a phone in airplane mode with Tailscale still connected doesn't fail
   a request to the tailnet, it hangs. So when the network hasn't answered a page or public file
   within 3 s (`NETWORK_LIMIT_MS`) and a copy exists, the copy answers; the request carries on,
   and its answer still replaces the copy. With no copy, the worker waits for the network.
   An address with no copy gets the browser's offline error: the copy of `/` would render the
   home screen at the wrong address. So no screen puts an id in its path: a goal is
   `/goals/view?id=…` (the old `/goals/[id]` redirects), and copies match ignoring the query.
4. **Hashed scripts are cache first** (`/_next/static/` names change with their contents); other
   public files are network first.
5. **Updates:** the worker's source carries the build's SHA, so every deploy is a new worker. It
   takes over at once (`skipWaiting`, `clients.claim`) and deletes other builds' caches. Pages are
   network first, so nobody stays on an old build while online. When a new worker takes over, the
   update banner checks `/api/version` at once instead of waiting for its next poll, and offers
   the reload as before.
6. **Its own CSP:** `/sw.js` is left out of the page policy (`src/proxy.ts`) and gets
   `SW_CSP`: `connect-src 'self'` so it can fetch this origin, nothing else. `Cache-Control:
   no-cache`, so the browser always checks for a new worker.
7. **Signing out (ADR-0128) deletes every cache** this origin holds, though none holds household
   data.
8. **Registered only in production builds.** In development the worker would serve stale chunks.

## Consequences

- After one visit, the app's page loads with the server off. Until #355 it then stops at sign-in,
  or at "Couldn't load your account", because the gate still asks the server.
- Every screen loads offline after the worker has installed once online, opened or not. A file
  that only a screen's scripts load later (not named in its HTML) is kept once it has loaded.
- The worker is a new place for a bug to strand a device; the update path is what fixes that, so
  it must stay simple. To remove the worker, ship one that unregisters itself.

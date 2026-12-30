# ADR-0133 — Screen changes offline stay in the page

**Status:** Accepted · **Date:** 2026-12-30 · **Issue:** #368 · **Amends:** ADR-0131 §1, ADR-0132 §2

## Context

Offline, a tap on Accounts waited ~6 s with nothing on screen: the router's `RSC` request ran
out its 3 s, and the full load it fell back to (#365) waited 3 s more for the page. A full load
also starts the app over. The household key lives only in memory, so with app lock on, every
offline screen change asked to unlock again. The owner found both on the phone (airplane mode,
Tailscale connected), and they block v1.0.

## Decision

1. **The worker keeps each screen's router data**, saved at install with the pages (`SCREENS`).
   It asks for the whole tree with only `RSC: 1`, at `?_rsc`, the cache-busting value Next 16
   expects with no router headers (otherwise it redirects, and a redirected copy would give the
   router the copy's address instead of the one asked for, losing a goal's `?id=`). Offline,
   a screen change gets that copy and Next applies it in the loaded page. Nothing reloads, and
   the key in memory stays.
2. **Its own cache, `nwt-router-<build>`.** Page lookups ignore the query, so a router copy
   in the page cache could answer a navigation, or the other way round. Activation keeps both
   of its own build's caches and deletes the rest. Sign-out deletes all of them (ADR-0128).
3. **No household data in it.** It is the same build's app shell in Next's wire form. Pages
   are client-rendered and decrypt on the device (ADR-0131 §2). The E2E checks every copy for the
   member's email. Live router answers are never kept: they depend on the router state sent.
   Prefetches never get a copy. Offline they fail fast, which costs nothing.
4. **The query is ignored, as for pages.** Goal detail reads its id on the device. Accounts
   reads its filter on the server, so offline it shows every account, as a full load already did.
5. **Known down.** A request that fails or runs out of time marks the network down in the
   worker, and any answer from it clears that. While it is down, copies answer at once and the
   network is still asked. The page's own calls (vault, list, wrap; ADR-0132 §2) do the same:
   500 ms (`KNOWN_DOWN_LIMIT_MS`) instead of 4 s, so a server that is back still answers first.
   Both forget on a reload or when the browser stops the worker, and the first wait comes back.
6. **Feedback:** `NavigationProgress` in the root layout shows a thin bar from a tap on an in-app
   link until the screen changes, giving up after 15 s.

## Consequences

- Offline, the first screen change waits up to 3 s, with the bar. Later ones take well under a
  second, with no unlock prompt (`e2e/offline-screens.spec.ts`, every request held).
- Applying a whole-tree answer to a partial request relies on Next's router. A Next upgrade
  must keep that E2E green. If it breaks, the fallback is #365's full load: slower, not stranded.
- A router copy from another build is never used: each build's worker has its own cache.
- Staying unlocked across a real reload is still #371 (`area:crypto`).

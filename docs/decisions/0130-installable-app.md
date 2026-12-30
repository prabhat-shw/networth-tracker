# ADR-0130 — Installing NetWorth as an app

**Status:** Accepted · **Date:** 2026-12-18 · **Issue:** #352

## Context

`docs/PLAN.md` and the README promise an installable PWA. It was never built, and nothing tracked it
until the owner asked for it during the first home setup (#347).

## Decision

1. **A manifest from `src/app/manifest.ts`**: standalone window, start page `/`. It is public and
   the same for everyone, so it says nothing about the household.
2. **iPhone and iPad** get `apple-icon.png` and the `appleWebApp` metadata.
3. **Icons are committed files**, drawn from one shape by `scripts/make-icons.mjs`. Nothing is
   generated at run time. The Android one that gets cut to shape keeps its drawing in the middle 80%.
4. **The browser keeps the page clear of the notch** (no `viewport-fit=cover`). Bottom sheets and
   the update banner also leave room for the home bar.
5. **No install button of our own.** Browsers offer it, and the guide says where. The iPhone hint
   (ADR-0041) now says to add a way back in first.
6. **Opening without a connection is separate** (#353): it needs a service worker, with its own risks.
7. **No pull to refresh** (#369): `overscroll-behavior-y: contain` on `html` and `body`. A reload
   drops the in-memory key, so app lock asks again, and sync already runs by itself.

## Consequences

- On an iPhone the Home Screen app keeps its own data, apart from Safari. Whoever set up in Safari
  signs in again there and needs a passkey, passphrase or recovery kit. The guide says to install first.
- An installed app belongs to its address. After the server's name changes, install it again.
- Prod and pre-prod look the same once installed: the name and icon don't say which is which.
- CI asks Chrome whether the app can be installed. The iPhone side is checked by hand.

_Last updated: 2026-12-30 (session 80: #369 no pull to refresh and #368 offline screen changes merged, both servers on e69a7b4, Android re-check passed, #375 filed; session 79: #362 split; #364 time limits and #365 every screen offline merged; pre-prod on c8a8627; Android offline walkthrough passed, found #368–#371; session 78: service worker #353, unlock offline #355 + one-visit fix #360, better-auth advisory #357, both servers upgraded, Android walkthrough found #362; session 77: first home setup, HTTPS through Tailscale Serve #349, installable app #352; session 76: M8 brief #332, CSP #334, encrypted backups #333, dependency advisories #336, sync after a restore #337, security review #342, safe error logs #343, least privilege #345, sign-out #346; earlier sessions: see SESSION_LOG.md) · next session: start here_

## Where we are

**Milestone:** M8 — Hardening & home deploy

Brief: [`docs/phases/M8.md`](phases/M8.md). Left: the owner's checks (#347, next: iPhone on prod) and the v1.0 release. #368 and #369 are merged and passed on the phone. **Order is fixed by the owner: M6 → M7 → M8; do not ask which milestone comes next.**

**M7 (closed, 20 issues):** estimated values on read ([ADR-0113](decisions/0113-m7-estimated-values.md)): dated rate table ([0114](decisions/0114-dated-rate-table.md)), accrual rules ([0115](decisions/0115-accrual-rules.md)), NPS universe ([0116](decisions/0116-nps-nav-universe.md)), money lent + chit ([0117](decisions/0117-money-lent-and-chit-schedules.md)), vehicle curve ([0118](decisions/0118-vehicle-depreciation.md)), RSU vest → lots ([0119](decisions/0119-rsu-vest-lots.md)), revalue nudge ([0120](decisions/0120-revalue-nudge.md)), won chit as a liability ([0121](decisions/0121-won-chit-liability.md)). Code: `src/domain/rates/`, `src/domain/estimates/`. Acceptance: `e2e/m7-acceptance.spec.ts`; guide 04 "Estimated values" + 06 revalue nudge, shots from `guide/estimates.spec.ts`. Open follow-up (ADR-0119): once a sell flow removes units from lots, `pendingTranches` must count sold units.

## Next session picks up

**#364 merged** (`c5bf166`, 4 s startup/pull limits, 15 s push, 3 s worker pages, `src/lib/time-limit.ts`) and **#365 merged** (`c8a8627`: every screen saved at install, `RSC` 3 s then `Response.error()` so Next does a full load, goal detail at `/goals/view?id=`). ADR-0131 §1–3 and 0132 §2/§6 amended.
**#369 merged** (`e84d4f4`, `overscroll-behavior-y: contain` on html/body, ADR-0130 §7). **#368 merged** (`e69a7b4`). [ADR-0133](decisions/0133-offline-screen-changes.md): the worker saves each screen's whole-tree router data at install (`RSC: 1` at `?_rsc`, cache `nwt-router-<build>`) and answers an offline screen change from it, so nothing reloads and the key stays; "known down" in the worker (copies at once) and in `kept()` (`KNOWN_DOWN_LIMIT_MS` 500 ms); `NavigationProgress` bar in the root layout. E2E `e2e/offline-screens.spec.ts`; full E2E (25) and browser (245) green locally. **Both servers on `e69a7b4`** (2026-12-30); owner re-checked on Android (airplane mode, Tailscale connected): screen changes stay unlocked and fast after the first, pull-down no longer reloads. **Next: [#347](https://github.com/prabhat-shw/networth-tracker/issues/347), install on iPhone (prod).** Owner asked for a show/hide toggle on passphrase fields: [#375](https://github.com/prabhat-shw/networth-tracker/issues/375) (size S, not blocking v1.0).

**Then #347: release v1.0.0, once the owner's checks are done**

1. **[#347](https://github.com/prabhat-shw/networth-tracker/issues/347) is in progress with the owner**, one step at a time. The home server is the owner's Windows PC (Docker Desktop), first set up 2026-12-17; HTTPS works through Tailscale Serve (#349, [ADR-0129](decisions/0129-https-through-tailscale-serve.md)). **Servers on that PC:** prod in `D:\Work\networth-prod` (project `networth-tracker`), pre-prod in `D:\Work\networth-preprod` with its own database and tailnet name (a Tailscale container in an uncommitted `docker-compose.override.yml`); this repo folder has no `.env`. **PWA:** install #352 ([ADR-0130](decisions/0130-installable-app.md)), service worker #353 ([ADR-0131](decisions/0131-service-worker.md)), unlock offline #355 + #360 ([ADR-0132](decisions/0132-unlock-offline.md)) merged; #364 + #365 merged. **Walkthrough 2026-12-24:** no real data on either server yet. **Pre-prod and prod are both on `e69a7b4`** (updated 2026-12-30: `git pull`, `GIT_SHA=$(git rev-parse --short HEAD) docker compose up -d --build` in its folder; the app listens on the container hostname, not 127.0.0.1). Android (Redmi K20 Pro, Tailscale login = the PC's Google account) joined the tailnet, installed pre-prod, signed in as its owner, passphrase, ₹50,000 test account (pre-prod: 3 records). After a sign-out and sign-in, app lock shows **on**: by design, sign-out deletes the device key (ADR-0043/0128). **Walkthrough 2026-12-30 (pre-prod, Android, airplane mode, Tailscale connected): passed.** Fast open, sync offline after ~4 s, Accounts opened offline never opened online, Test bank edited to ₹60,000 and synced (records 3→4, versions 3→5). Docker Desktop doesn't start with Windows: start it before a walkthrough (servers come back by themselves). Re-check after #368/#369 passed the same day. Next: iPhone on prod. #359 (email editable on the code step) is filed, not blocking. **Owner checks left, in order:** install on iPhone (prod) and Android (pre-prod), sign in as the first owner and add data, backups (H5; needs a second device for the age key and the copy), restore drill (H7), phone smoke test. **#292 stays open** until H5 and H7 are done. Then one small PR (version, CHANGELOG, README, PLAN) and the tag. Not blocking v1.0: #375 (passphrase show/hide), #340 (member removal, key rotation), #359, #112, #93, #370 (look and feel: owner finds it plain; sync status lacks "last synced"; "Add transaction" crowds the account name), #371 (stay unlocked across reloads, `area:crypto`, decide first).
2. **Owner checks after deploy:** the first real `price-ingest` log line for `nps` (≈150 schemes; ADR-0116 §5, the source was not verified live); one PPF estimate against a real passbook (rupee rounding, ADR-0115); the rate rows in `table.ts` against the DEA/EPFO notifications.
3. **Guide screenshot to redo:** `docs/guide/img/security-phone.png` predates the Signed-in devices list. It needs Docker: `guide/shots.spec.ts` (see Guide shots below).

## Gotchas / open threads

- Insights UX: inflation 8% ([ADR-0014](decisions/0014-projection-defaults.md)), tap budgets ([ADR-0017](decisions/0017-tap-budgets.md)). Issue #14 decided: all six ideas accepted as #25–#32 on M3/M5/M7/M8 ([ADR-0016](decisions/0016-features-borrowed-from-other-apps.md)); licence AGPL-3.0-only ([ADR-0015](decisions/0015-agpl-licence.md)). New deps must be AGPL-compatible.
- **Passkey PRF** can't run in headless Chrome (tests fake `PrfApi`): verify fast unlock on a real phone.
- **Staging migrations are manual**: after any new `drizzle/` migration, run `pnpm db:migrate`
  against Neon's unpooled URL (DEPLOYMENT.md step 4) *before* merging code that needs it ("…already exists, skipping" NOTICEs are harmless).
- Neon URLs may carry `channel_binding=require`; if staging reports `db:"down"`, strip it in `client.ts`. **Vercel:** import the repo only once (a re-import made a duplicate project, since deleted).
  Env vars need a **Redeploy** to take effect. `APP_ORIGIN` = the staging URL (used from M1 auth).
- **Docker on Windows:** the image only builds because of the new `.dockerignore`; never
  remove `node_modules` from it. Docker Desktop must be running (`docker info`).
- **E2E (ADR-0035):** Playwright's 300 s webServer timeout can expire on a cold `next build`: build with the E2E env
  (`e2e/env.ts`) and `pnpm start -p 3100` first; `reuseExistingServer` picks it up locally.
  `docker compose -f compose.e2e.yml -p nwt-e2e up -d --wait`, `pnpm e2e`, then `down -v`
  (Docker Desktop running). CI: `.github/workflows/e2e.yml`, path-filtered. Windows reserved port 55432?
  Remap db via a local compose override (`ports: !override`) and set `E2E_DATABASE_URL`.
- **Social recovery (spouse re-wrap to a new identity) is not built:** the server refuses a vault
  public-key change (ADR-0022), so a member who lost every method cannot start over: #112 (size:L, ADR first).
- New household-scoped routes: call `guardHousehold` first; never answer 403 (ADR-0021). Export every API handler through `safeRoute` (ADR-0126; a test checks).
- Server tests that touch SQL: use PGlite with the real migrations (`migratedDb()` from `db/test-db.ts`), not
  the Better Auth memory adapter, which hides schema bugs.
- Repo is **public** (ADR-0010); `main` protected (PR + green `verify`/`security`). Kanban: https://github.com/users/prabhat-shw/projects/2. Move cards as you go.
- **Merging:** `gh pr merge <N> --squash` works from this machine (runs as the owner's account) once checks are green. "Base branch policy prohibits the merge" with green checks = a cancelled duplicate CI run (labels set at `gh pr create`): `gh run rerun <id>` each cancelled one.
- The app can't change tables at run time (ADR-0127): every DDL is a migration. Compose, Dockerfile or Caddy changes run `scripts/stack-test.sh` in CI. It refuses to run next to a real `.env`: locally, run it in a copy of the repo.
- Merge policy (owner): merge when CI is green **and the owner says so** in the session
  (the auto-mode classifier blocks unrequested merges). `area:crypto`/`area:security` always wait for approval.
- `docs/` is excluded from Biome; `next dev` appends an agent-rules block to `CLAUDE.md` (committed on purpose).
- Money is integer **paise**; use `src/domain/money.ts`.
- Crypto: never export a private key or HDK except via `wrapKey`; `open` failures are always
  `DecryptError` (no detail). `gh issue list -m` needs the full milestone title.
- **Docs per PR (ADR-0032):** CI fails `src/` changes without `CHANGELOG.md` (label `no-changelog` for
  internal work); `/handoff` walks the kb/07 table; PR body = filled-in `.github/pull_request_template.md`.
- Two PRs in flight both append `SESSION_LOG.md` and regenerate the README block: after the first
  merges, merge `main` into the second, keep both log lines, `pnpm docs:sync`.
- New issues are not auto-added to the Kanban: `gh project item-add 2 --owner prabhat-shw --url …`.
- **Vitest browser port:** Hyper-V can reserve 63315 (`EACCES`); add `api: { port: 51733 }` to the browser project
  in `vitest.config.mts` locally (Vitest 5 ignores CLI/`browser.api`), and don't commit it.
- Browser tests: `render()` from vitest-browser-react is async; await it. `HouseholdSync` fakes need **stable** `universes()` and `records()` results (a fresh `{}` or `[r]` per call loops). **Parallel worktree tracks (ADR-0081)** cost ~44 min of concurrent `pnpm install` here and low memory killed local typechecks: rely on CI, or run tracks in sequence. `toHaveTextContent` timed out on
  matching text here: assert with `getByText(/…/)` instead. Python edits on Windows: open with `newline=''` or files turn CRLF.
- `src/server/records.pg.test.ts` (and `prices.pg.test.ts`) can time out in a full local `pnpm test` under load; it passes alone.
- **Dated E2E history:** `context.clock.setSystemTime(...)` moves only the browser's `Date` (server, cookies and timers stay real) and survives reloads; the snapshot writer runs on the first sync after a reload, so wait for it before editing (see `settle()` in `e2e/m5-acceptance.spec.ts`). Keep other members' pages on `about:blank` meanwhile, or they write a snapshot dated by the real clock. The lens store isn't persisted: check it across screens with in-app links, not `goto`. The writer runs after *every* successful sync once any asset exists: a check-in whose snapshot must hold several new records adds them offline (`context().setOffline(true)`, on one screen; client navigation fails offline), then reconnects (`e2e/m7-acceptance.spec.ts`).
- **Guide shots:** run one script alone (`pnpm exec playwright test -c playwright.guide.config.ts guide/<name>.spec.ts`) so other images don't churn; a single member needs a recovery kit or Home shows "Changes are waiting". Reload loops hit the auth rate limit (30/min per IP, all browsers share one) and land on sign-in: `delete from rate_limit` before a burst (`unthrottle` in `guide/money.spec.ts`). Sheets need a `focus` locator in `shot()` (viewport shot); units are typed without commas. The guide config has `actionTimeout: 30_000`.
- **Browser tests share one IndexedDB across files:** a test that leaves a device key or records behind breaks `device-store.browser.test.tsx`. Clear them in `afterEach`, and run the whole browser project before pushing.
- **Secret scan (gitleaks) reads every commit of a PR:** a flagged test value can't be fixed by a later commit. Use obviously fake strings (`test-only-not-a-secret`).
- **Stacked PRs:** after the first is squash-merged, merge `main` into the second (doc conflicts are expected), then set its base to `main`.
- **Price E2E:** seed with `ingestFixtures()` (`e2e/prices.ts`), never real feeds; `reload()` after seeding (404s are remembered per page load).
- **Check exit codes, not output text** (Biome's ANSI output hides failures; use `NO_COLOR=1`). **E2E specs that import a CAS:** may skip setting a display name since #288 (ADR-0112); `selectOption({ index })` on a missing option waits out the test timeout. A killed `pnpm start` shell leaves `node` on port 3100: stop it by port. Python/sed edits: check for CRLF first.
- **Tailscale on a phone in airplane mode stays "Connected"**: requests hang, they don't fail. Test offline both ways (Tailscale up and disconnected). Playwright's `setOffline` only shows the fast-failing case; `context().route("**/*", () => {})` holds every request, the worker's included (`e2e/offline-start.spec.ts`). New startup or sync call → give it a limit from `src/lib/time-limit.ts`. New screen → add it to `SCREENS`, and keep ids out of its path (query instead).
- **Offline (ADR-0131/0132):** the gate falls back on IndexedDB `nwt-kept` only for a thrown fetch or 502/503/504 (`isUnreachable` in `src/features/offline/kept.ts`); any other answer is the truth. New startup call to the server → wrap it the same way, or offline start breaks again. The service worker runs in production builds only, so `pnpm dev` has none. E2E pages are controlled by it: a page fetched before it took over isn't cached (`e2e/offline-start.spec.ts` visits twice). New cache rule → `cacheRule` in `src/lib/service-worker.ts`, never by hand in the worker source.
- **CSP (ADR-0122):** no third-party asset, `blob:` worker or server-rendered `style=`. New worker → import `@/lib/zod-jitless` first. All pages render per request (root layout awaits `connection()`).
- **Accruing fixtures (M7):** a browser or E2E fixture with a PPF/EPF/SSY/FD/RD/NSC/KVP/SCSS dated in the past now grows with the real clock (ADR-0113): give it `asOf` = today (`istDate(new Date())`) or use a deposit that has already matured, else totals drift.
- **Form-fields test** (`src/features/add/fields.test.ts`) fills required fields plus optional units and ints: a fully filled form must be valid (NPS scheme needs units, RSU grant needs months).
- **Rate table chore (ADR-0114):** after each quarter's DEA small-savings OM (end Mar/Jun/Sep/Dec) and each EPFO credit order, add a row or move `through` in `src/domain/rates/table.ts` (small savings through 2026-12-31, EPF through 2026-03-31), else captions say "latest rate assumed".

## Resume command

```
cd D:/Work/claude-apps/networth-tracker && git switch main && git pull && gh issue view 369
```

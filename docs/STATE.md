_Last updated: 2026-12-13 (session 75: #326 M7 acceptance E2E, PR open; session 74 merged #317, #315, #323; earlier sessions: see SESSION_LOG.md) · next session: start here_

## Where we are

**Milestone: M7 — Long-tail coverage** (brief `docs/phases/M7.md`, design [ADR-0113](decisions/0113-m7-estimated-values.md), accepted). **Order is fixed by the owner: M6 → M7 → M8; do not ask which milestone comes next.** M6 closed 2026-12-13.

**Shipped in M7 so far (all merged):**
- **#295** dated rate table ([ADR-0114](decisions/0114-dated-rate-table.md)): `src/domain/rates/` = `table.ts` (`RATES`: kind → `{ period: quarter | fy, rows: { from, bps }[] (changes only), through }`; ppf/ssy/nsc/kvp/scss from 2020-04-01, epf from FY 2008-09; FD/RD not covered) + `rate-on.ts` (`rateOn` → `{ bps, period, carried }`, `null` before the table, `RangeError` for an unknown kind; `periodOf`).
- **#296** accrual maths ([ADR-0115](decisions/0115-accrual-rules.md)): `src/domain/estimates/` = `accrual.ts` (`accrue(data, legs, today)`; FD cumulative/payout, RD schedule, NSC/KVP yearly, SCSS calendar payouts; `legsByAccount`), `monthly.ts` (PPF/SSY lowest balance 5th–month end, EPF month-start balance; credited 31 Mar to the rupee), `growth.ts` (micro-paise `bigint`, anniversary-month clock), `calendar.ts` (+ `istDate`, re-exported by `snapshot.ts`).
- **#306** wiring: `Valuation` source `estimated` (`basis: accrued`, `from`, `through`, `carried`) from `valuation(data, universes, now, legs)`; legs via `useLegsByAccount` into `useValuations`, the snapshot writer and the timeline (`buildSnapshot(…, legs[])` by asset index); captions "estimated from rates to <d>" / "estimated · latest rate assumed"; Home note via `priceSummary().estimated`; guide 04 "Estimated values".
- **#297** NPS feed ([ADR-0116](decisions/0116-nps-nav-universe.md)): universe kind `nps`, `parseNps` (header or positional; a row counts only if its date reads as the asked day), `fetchNps` = Protean `NAV_File_DDMMYYYY.zip`; no backfill. **#309**: `nps` record optional `instrument` `{ source: "nps", code }` + `quantity` (a scheme needs units); valuation units × NAV; picker "Scheme id (optional)".
- **#298** RSU vesting: `rsu` optional `granted` + `vestMonths` (both or neither) + `cliffMonths`; `src/domain/estimates/vesting.ts` (`vestedUnits`, `grantOf`, `rsuSplit`); valuation prices vested units; Accounts "N unvested · not counted".
- **#299** (merged, PR #318) money lent + chit ([ADR-0117](decisions/0117-money-lent-and-chit-schedules.md)): `src/domain/estimates/lending.ts`, dispatched from `accrue`; `moneyLent.compounding` (simple | yearly, clock = `asOf`), repayments settle interest first; `chitFund.prizeMonth`/`prizeAmount` (≤ `monthsTotal`), +1 instalment per month after `asOf` until prize/last month, then manual; `basis: "schedule"`, caption "estimated from schedule to <d>".
- **#300** vehicle curve ([ADR-0118](decisions/0118-vehicle-depreciation.md); merged, PR #319): `vehicle` optional `depreciation` `{ method: declining | straightLine, rateBps }`; `estimates/depreciation.ts` (`depreciate`, anniversary clock, declining compounds yearly + linear within the year); `basis: "depreciated"`, caption "estimated · depreciated from <d Mon yyyy>"; form `group.part` spec keys + `initial` (new record only; `fieldInputs(specs, editing?.data)`). The `revalue` nudge was split to **#317**.
- **#312** RSU vest → lots ([ADR-0119](decisions/0119-rsu-vest-lots.md), merged, PR #320): `estimates/vest-lots.ts` (`tranches`, `pendingTranches` matched by units, `recordVests`, `lotCost`, `latestUnitPrice`); Accounts `rsu-vests.tsx` "Record N vested" sheet, cost per unit typed (prefilled with the latest price), one lot per vest date. Follow-up (ADR-0119): once a sell flow removes units from lots, `pendingTranches` must count sold units or the button returns.
- **#317** revalue nudge ([ADR-0120](decisions/0120-revalue-nudge.md), merged, PR #322): `dashboard.ts` `needsRevalue` + `revalueDue(assets, lens, today)` (asOf > 365 days; realEstate, valuable, unlisted, non-term insurance, uncurved vehicle); `nudges({ revalue })` adds **one** `revalue` nudge (oldest + `more`), ranked after goals, before stale prices; Home "Update it" → `/accounts#edit=<id>` (`editOnAccounts` exported from `snapshot-cards.tsx`). **#315** won chit ([ADR-0121](decisions/0121-won-chit-liability.md), merged, PR #324): `lending.ts` `chitWon` → valuation `value: 0` + `owed`; `owedItems(asset, v)` appended in `valuedItems`, `buildSnapshot`, Home `summarize`. **#323** (merged, PR #325): Goals `sources` adds it unearmarked; Accounts `chit-owed.tsx` (`owedOf`, `ChitWonNote`) + a derived "· instalments left" row in Loans & Debts.

## Next session picks up

1. **M7, remaining:** **#326** M7 acceptance E2E (`e2e/m7-acceptance.spec.ts`, PR #327, CI green; merge when the owner says). Then file and do the **M7 guide section** (brief scope item 9), which closes M7. The spec clocks 15 Apr 2025 → 15 Apr 2026 and hand-computes PPF ₹1,26,343 (₹8,342.50 interest → half-up), RSU 200 of 400 vested, a won chit owing ₹20,000, a car at ₹8,50,000; total ₹48,60,023.
2. **Owner checks after deploy:** the first real `price-ingest` log line for `nps` (≈150 schemes; ADR-0116 §5, the source was not verified live); one PPF estimate against a real passbook (rupee rounding, ADR-0115); the rate rows in `table.ts` against the DEA/EPFO notifications.
3. **Then M8** (v1.0 hardening): #291 CSP, #292 backups + restore drill, #293 security review, #294 advisories, #93 Google sign-in (later).
4. **Home server upgrade** is the owner's (not this machine): DEPLOYMENT.md H4, then smoke-test on a real phone.

## Also open

- Insights UX: inflation 8% ([ADR-0014](decisions/0014-projection-defaults.md)), tap budgets ([ADR-0017](decisions/0017-tap-budgets.md)). Issue #14 decided: all six ideas accepted as #25–#32 on M3/M5/M7/M8 ([ADR-0016](decisions/0016-features-borrowed-from-other-apps.md)); licence AGPL-3.0-only ([ADR-0015](decisions/0015-agpl-licence.md)). New deps must be AGPL-compatible.

## Gotchas / open threads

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
- New household-scoped routes: call `guardHousehold` first; never answer 403 (ADR-0021).
- Server tests that touch SQL: use PGlite with the real migrations (`migratedDb()` from `db/test-db.ts`), not
  the Better Auth memory adapter, which hides schema bugs.
- Repo is **public** (ADR-0010); `main` protected (PR + green `verify`/`security`). Kanban: https://github.com/users/prabhat-shw/projects/2. Move cards as you go.
- **Merging:** `gh pr merge <N> --squash` works from this machine (runs as the owner's account) once checks are green.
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
- **Dated E2E history:** `context.clock.setSystemTime(...)` moves only the browser's `Date` (server, cookies and timers stay real) and survives reloads; the snapshot writer runs on the first sync after a reload, so wait for it before editing (see `settle()` in `e2e/m5-acceptance.spec.ts`). Keep other members' pages on `about:blank` meanwhile, or they write a snapshot dated by the real clock. The lens store isn't persisted: check it across screens with in-app links, not `goto`.
- **Guide shots:** reload loops hit the auth rate limit (30/min per IP, all browsers share one) and land on sign-in: `delete from rate_limit` before a burst (`unthrottle` in `guide/money.spec.ts`). Sheets need a `focus` locator in `shot()` (viewport shot); units are typed without commas. The guide config has `actionTimeout: 30_000`.
- **Price E2E:** seed with `ingestFixtures()` (`e2e/prices.ts`), never real feeds; `reload()` after seeding (404s are remembered per page load).
- **Check exit codes, not output text** (Biome's ANSI output hides failures; use `NO_COLOR=1`). **E2E specs that import a CAS:** may skip setting a display name since #288 (ADR-0112); `selectOption({ index })` on a missing option waits out the test timeout. A killed `pnpm start` shell leaves `node` on port 3100: stop it by port. Python/sed edits: check for CRLF first.

- **Snapshot writer timing:** it writes today's snapshot after *every* successful sync once any asset exists, not once per page load. An E2E check-in that adds several records whose snapshot must include all of them adds them offline (`context().setOffline(true)`, staying on one screen, since client navigation fails offline), then reconnects (see `e2e/m7-acceptance.spec.ts`).
- **Accruing fixtures (M7):** a browser or E2E fixture with a PPF/EPF/SSY/FD/RD/NSC/KVP/SCSS dated in the past now grows with the real clock (ADR-0113): give it `asOf` = today (`istDate(new Date())`) or use a deposit that has already matured, else totals drift.
- **Form-fields test** (`src/features/add/fields.test.ts`) fills required fields plus optional units and ints: a fully filled form must be valid (NPS scheme needs units, RSU grant needs months).
- **Rate table chore (ADR-0114):** after each quarter's DEA small-savings OM (end Mar/Jun/Sep/Dec) and each EPFO credit order, add a row or move `through` in `src/domain/rates/table.ts` (small savings through 2026-12-31, EPF through 2026-03-31), else captions say "latest rate assumed".

## Resume command

```
cd D:/Work/claude-apps/networth-tracker && git switch main && git pull && gh issue list -m "M7 Long-tail coverage" -s open
```

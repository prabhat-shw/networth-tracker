_Last updated: 2026-12-06 (session 61: #231 guide sections, closes #183; #220 rows → drafts, ADR-0088) · next session: start here_

## Where we are

**Milestone:** M5 — Dashboard, goals & insights (brief: `docs/phases/M5.md`). Issues: new **#191–#201**, plus #28, #29, #30, #34 and #183 (last). **#191** settled the brief's eight questions (ADR-0071) and added `src/domain/goals/`: `projectGoal` (inflated target, progress, required SIP rounded up, status at 100%/80%, `targetPassed`) and `suitability` (warns by record kind). **#192** shared lens: `src/features/lens/` (zustand `useLensStore`, `useLens`, `LensBar`; resets on lock) on Home, Accounts, Goals. **#193** timeline `/networth`: `src/domain/timeline.ts` + `src/features/timeline/` (Recharts, time axis, `--chart-N` tokens in `globals.css` resolved to hex for SVG). **#194** Home dashboard (ADR-0072): `src/domain/dashboard.ts` (`trend`, `composition`, `nudges`), `src/features/home/overview.tsx` + `nudges.tsx`; Accounts takes `?bucket=` via the page's `searchParams`. **#195** (ADR-0073): goal schema v2 (`monthlyContribution`), `useGoalBook` in `src/features/goals/goal-status.tsx` (list, detail and Home nudges share it), `/goals/[id]` detail (`goal-detail.tsx`); `GoalDialog` moved to `goal-dialog.tsx`. **#196** (ADR-0074): `src/domain/allocation-edit.ts` (`readDrafts`, `remainder`, `tagRemainder`); `src/features/allocations/` = strip + sheet (`allocation-editor.tsx`), body + hooks (`allocation-form.tsx`), bulk view (`bulk-tag.tsx`, `/accounts?untagged=1[&goal=]`). **#197** (ADR-0075): goal schema **v3** (`autoTag`); `src/domain/goals/auto-tag.ts` (`matchRules`, `rulesOf`, `autoTags`: untagged records only); rule editor `goal-form` → `auto-tag-fields.tsx`; account form pre-fills via `ruleTags` in `add/goal-tags.tsx`; "Apply rules to N untagged" (confirmed) in `bulk-tag.tsx`. **#198** (ADR-0076): `src/domain/transaction-entry.ts` (`accountHistory`, `counterpart`, `draftOf`, `planEntry`, `legsToDelete`); `src/features/transactions/` = sheet from each Accounts row (`transactions-sheet.tsx`) + form (`transaction-form.tsx`); transfers written/deleted as a pair. **#199** (ADR-0077): `src/domain/insights/` = `xirr.ts` (`xirr` bisection, `cagr`, `yearsBetween`) + `this-year.ts` (`thisYear`, `bucketFlows`, `shiftMonths`; Household only, 2-month minimum, 8%); `/insights` page + `src/features/insights/insights.tsx`; Home nav link. **#200** (ADR-0078): `src/domain/insights/shape.ts` (`Holding`/`holdingOf`, `liquidityLadder` via `LIQUIDITY_TIER`, `concentration`) + `changes.ts` (`monthChange` by bucket, `hygiene` by days × share); cards in `src/features/insights/snapshot-cards.tsx`, each in a `CardBoundary`. **#214** (ADR-0079; #30 split into #214 + #215): universe kind `index` = NSE `ind_close_all` (`src/domain/prices/indices.ts`, `NIFTY_50` = price index, TRI not fetchable); `src/server/price-backfill.ts` runs after each `ingestAll`, 25 weekdays back per run to a year. **#215** (ADR-0080, closes #30): `src/domain/insights/benchmark.ts` (`benchmarkSeries`, `closeOn` ≤7-day gap, `benchmarkReturn`) → `thisYear().returns.benchmark`; `GET /api/prices/benchmark` (`src/server/price-series.ts`, whole series, no params); `useBenchmark` on Insights. **#31** (M7, ADR-0084): `src/domain/insights/nominees.ts` (`nomineeGaps` by value, exempt kinds, `lacksNominee`); `src/features/insights/nominee-gaps.tsx` = Insights "Nominees" card + Accounts "No nominee" chip, per-asset dismissals in device `localStorage`. **#28** (ADR-0082): `src/domain/tax/` = `rules.ts` (`CAPITAL_GAINS` rows by FY, `fyOf`, `rulesFor` carries the last row forward) + `capital-gains.ts` (`estimateTax`: lots → per-person net per class × term, exemption per person, cess, slab assumed 30%; fund class from its name); `src/features/tax/post-tax.tsx` (`usePostTaxStore` toggle, off on lock) on the Home hero (lens-aware) and an Insights "After tax" card. **#219** (ADR-0083, M6 groundwork, part 1 of #190): new `src/parsers/` = `zip.ts` (`readZip`, every entry, `DecompressionStream`, `ZIP_CAPS` bomb guard; refuses encrypted/ZIP64), `xml.ts` (strict tokenizer, no DTDs), `xlsx.ts` (`readXlsx` → `{ sheets: { name, rows: string[][] }[], date1904 }`, `excelSerialToIso`); tests build zips via `zip-fixture.ts`. **#220** (ADR-0088, part 2): `src/parsers/interim/` = `holdings.ts` (`readHoldings(wb, { today })` → per row `draft` | `skipped` (EXAMPLE) | `unmapped` + reasons; headers by name; template v1 via an optional `Lists` `Template version` cell), `cells.ts` (`decimalCell` string rounding, `dateCell`), `owners.ts` (`parseOwners` → names + bps), `kind-fields.ts` (fields from the Zod schemas; `defaulted`/`missing`/`ignored` for review); kind labels → `src/domain/records/kind-labels.ts`, `parseRupees`/`parsePercent` → `money.ts` (re-exported by `features/add/kinds.ts`). Monthly totals not imported; template stays outside the repo. **#29** (ADR-0085): `src/domain/insights/commission-drag.ts` (`directTwins` from normalised AMFI names, `commissionDrag` per lot = value × (k^(d/T) − 1)); baseline = `/api/prices/universe/amfi/oldest` (new `oldest` date, one fixed request); "Regular vs direct" card in `src/features/insights/commission-drag.tsx`. **#34** (ADR-0086): prototype gaps reviewed; institution suggestions (`src/domain/records/institutions.ts` → `<datalist>` in `src/features/add/institution-options.tsx`, field `autoComplete="off"`); UX §3.2 synced; leftovers → **#227** (M8). **#201** M5 acceptance E2E: `e2e/m5-acceptance.spec.ts` (clocked check-ins → real snapshots; timeline, lens, goal fixture, allocation + rule sync to B, XIRR 14.8%, leak scan). **#230** (ADR-0087, part 1 of #183): `pnpm guide:shots` (`guide/shots.spec.ts`, `playwright.guide.config.ts`; E2E stack only, refuses other origins/DBs; phone + desktop PNGs in `docs/guide/img/`, probe hidden) and `pnpm guide:pdf` (`scripts/guide-pdf.mjs`, Markdown subset → Chromium `page.pdf()`, `user-guide.pdf` git-ignored, for releases); `docs/guide/README.md` = intro, privacy, contents. **#231** (closes #183, part 2): nine sections `docs/guide/01-…09-*.md` (sign-in + kit, accounts + joint, lens, prices, goals, Home + timeline, inviting, lock + recovery, offline + sync); shots split into `guide/shots.spec.ts` (access flows), `guide/money.spec.ts` (clocked check-ins, stale then fresh fixtures with fund names, goals) and helpers `guide/shoot.ts`; README links the guide. M4 — Prices & valuation closed on GitHub 2026-11-01. M0–M3 closed (M3 milestone closed on
GitHub 2026-10-31; the M0 milestone is still open there with no issues). M3 ended with #27 linked transfers
(ADR-0062) and #26 tax lots (ADR-0063). Staging is live on main. The M4 brief has eight design questions for
ADR-0064 and eleven issues, **#162–#172**. **#162** settled them (ADR-0064, amends ADR-0005's sources):
`src/domain/prices/price.ts` (`marketValue`, 12-decimal prices) and `universe.ts` (file schema, `lookup`, `fxRate`).
**#163** `parseAmfi` (`src/domain/prices/amfi.ts`): universe gains optional `names`, `isins`, per-code `dates`.
**#164** `parseNse`/`parseBse` (`bhavcopy.ts`): UDiFF CSV by ticker symbol. **#165** `parseSpark` (`us.ts`, list in
`us-tickers.ts`), `parseCoinGecko`, `parseFrankfurter`, `parseIbja` (`metal.ts`), plus `priceFromNumber`/`ratio`/
`settleDates`; fetch edge `src/server/price-feeds.ts`. **#166** (ADR-0065): `price_universes` (migration 0009),
`ingest()` + `serveUniverse()` in `src/server/prices.ts`, route `/api/prices/universe/:kind/:date|latest`, `unzip.ts`. **#167** (ADR-0066): `src/server/price-schedule.ts`
(`ingestAll`, `runDate`, `nextRun`), home timer in `src/instrumentation.ts` (23:30 + 07:00 IST, `PRICE_INGEST=off`),
staging `vercel.json` crons → `/api/cron/prices` (`CRON_SECRET`). **#168** (ADR-0067): Dexie `nwt-prices`
(`src/db/price-store.ts`), `src/sync/price-refresh.ts` (once per price day, 07:30 IST turnover, ETag) on the sync triggers.
**#169** (ADR-0068): `valuation`/`valuedItems` (`src/domain/prices/valuation.ts`), `universes()` on the sync handle,
`useUniverses`/`useValuations`, captions in `src/features/prices/price-caption.tsx` (Accounts per row; Home/Goals oldest date). **#170** (ADR-0069): `searchUniverse` (`search.ts`), `InstrumentPicker` in the add form (local search, fills value). **#171** (ADR-0070): `snapshot` type, id from `crypto/snapshot-id.ts`, `sync/snapshot-writer.ts`. **#172** M4 acceptance E2E: `e2e/m4-acceptance.spec.ts`, fixtures seeded through the real `ingest()` by `e2e/prices.ts`. **Push needs a recovery method** (ADR-0040).

## Next session picks up

1. **#231 in review** (last M5 issue): after merge the owner closes M5 and attaches `pnpm guide:pdf` output to a release. When a screen changes, rerun `pnpm guide:shots` (both specs) and fix the section; social recovery (#112) gets a guide paragraph only once built. Parallel tracks (ADR-0081): #219 xlsx reader and #220 rows → drafts merged; next #222 (resolve owner/goal names, `prepareWrite` dry run, dedupe) → #223 (review screen shows `unmapped`/`defaulted`/`missing`/`ignored`) (#190 split); #112 design ADR held for an in-session review. ADR-0085 follow-ups: a "switch to direct" nudge (exit load, CG caveats). ADR-0082 follow-ups: a slab setting, realised gains this FY, a stored fund category (M6 import), and a new `CAPITAL_GAINS` row each budget. After deploy, check the logs for `price-backfill` lines: the Nifty year fills in about a week. ADR-0078 follow-ups: "This year" cards still compute in the page (no `CardBoundary`); per-account movers need per-account snapshot values; an employer field would beat "institution on EPF/RSU". ADR-0077 follow-ups: declared rates need a dated rate table (#28's); lens-aware cards need per-member buckets in snapshots. Optional follow-up (ADR-0075): amber chip on "a rule matches". #34: Home's "fits one phone screen" is done (#194). Owner to decide: where the Insights Forecast panel (UX §3.11) goes in PLAN.md.
2. **Home server upgrade** is the owner's (not this machine): DEPLOYMENT.md H4, then smoke-test on a real phone.
#140 E2E nudges sync with the probe's "Open records"; "Owned by" lists a member only after their profile syncs. Deferred: count-up animation,
the sell flow that calls `consumeFifo` (M5/M6), transaction entry UI (M5/M6). Known gap (ADR-0054): a member can tombstone another's profile.

## Also open

- Insights UX: inflation 8% ([ADR-0014](decisions/0014-projection-defaults.md)), tap budgets ([ADR-0017](decisions/0017-tap-budgets.md)). Issue #14 decided: all six ideas accepted as #25–#32 on M3/M5/M7/M8
  ([ADR-0016](decisions/0016-features-borrowed-from-other-apps.md)); licence AGPL-3.0-only ([ADR-0015](decisions/0015-agpl-licence.md)). New deps must be AGPL-compatible.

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
- Browser tests: `render()` from vitest-browser-react is async; await it. `HouseholdSync` fakes need a **stable** `universes()` object (a fresh `{}` loops). `toHaveTextContent` timed out on
  matching text here: assert with `getByText(/…/)` instead. Python edits on Windows: open with `newline=''` or files turn CRLF.
- `src/server/records.pg.test.ts` (and `prices.pg.test.ts`) can time out in a full local `pnpm test` under load; it passes alone.
- **Dated E2E history:** `context.clock.setSystemTime(...)` moves only the browser's `Date` (server, cookies and timers stay real) and survives reloads; the snapshot writer runs on the first sync after a reload, so wait for it before editing (see `settle()` in `e2e/m5-acceptance.spec.ts`). Keep other members' pages on `about:blank` meanwhile, or they write a snapshot dated by the real clock. The lens store isn't persisted: check it across screens with in-app links, not `goto`.
- **Guide shots:** reload loops hit the auth rate limit (30/min per IP, all browsers share one) and land on sign-in: `delete from rate_limit` before a burst (`unthrottle` in `guide/money.spec.ts`). Sheets need a `focus` locator in `shot()` (viewport shot); units are typed without commas. The guide config has `actionTimeout: 30_000`.
- **Price E2E:** seed with `ingestFixtures()` (`e2e/prices.ts`), never real feeds; `reload()` after seeding (404s are remembered per page load).
- **Check exit codes, not output text** (Biome's ANSI output hides failures; use `NO_COLOR=1`).

## Resume command

```
cd D:/Work/claude-apps/networth-tracker && git switch main && git pull && gh issue list -m "M5 Dashboard, goals & insights" -s open
```

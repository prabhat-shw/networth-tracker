# ADR-0079 — Nifty 50 benchmark: the `index` universe from NSE's daily file

**Status:** Accepted · 2026-12-05 · issue #214 (part 1 of #30) · amends [ADR-0064](0064-prices-and-valuation.md) (sources) and [ADR-0071](0071-m5-dashboard-and-goal-maths.md) §8

## Context

#30 asks for portfolio XIRR next to the Nifty 50 **Total Return Index** on the same cash-flow
dates. ADR-0071 §8 planned a new universe kind plus a one-off load of the TRI history, and
said to re-verify the source. Re-verified on 2026-12-05:

- **niftyindices.com** is the only official TRI source. Its download is a POST endpoint that
  only answers inside a browser session, so a plain request gets a redirect and an error.
  Faking a session would be scraping and would break quietly. Rejected.
- **NSE's archive** `ind_close_all_DDMMYYYY.csv` answers plain requests. It is one public file
  per trading day, listing the close of every index (about 170), with P/E, P/B and dividend
  yield. It has the Nifty 50 **price** index but no Nifty 50 TRI row. "Nifty 50 Futures TR
  Index" is a different index.

## Decision

1. **Benchmark = the Nifty 50 price index** (owner's choice). The UI labels it "excludes
   dividends". The Nifty 50 yields about 1.3%, so the benchmark understates a TRI by roughly
   that much a year. We don't estimate a TRI from the yield: a derived series would drift from
   the official one while looking authoritative.
2. **New universe kind `index`**, added to `UNIVERSE_KINDS`. The file is the whole
   all-indices close for a trading day (`parseIndexClose`, `src/domain/prices/indices.ts`).
   Codes are upper-cased index names (`NIFTY_50` = `"NIFTY 50"`). Names longer than the
   32-character code limit are skipped and counted. Prices are index points; `currency`
   stays `INR` because the schema needs one. It isn't an instrument source: `lookup` and
   `InstrumentSource` exclude it, so no holding can be priced from it.
3. **Daily ingest unchanged.** `ingestAll` fetches it with every other kind. The URL is built
   from the trading date only (ADR-0005: the same request for everyone), and the client's
   refresh downloads it like any universe.
4. **History by backfill, not a one-off load.** After each run, `backfillStep`
   (`src/server/price-backfill.ts`) walks back from the oldest stored `index` file over
   weekdays. It takes at most 25 files per run and stops when a year (366 days) is covered.
   A holiday's 404 is skipped; five misses in a row end the run, since the feed looks down.
   Twice-daily runs fill the year in about a week after deploy, on both the home server and
   staging, with no manual step. Gaps after the oldest file (an outage) aren't refilled.
   `RETENTION_DAYS` (400) already keeps a year.
5. **Part 2 (#215)** serves the history to the client as **one whole series**. Per-date
   requests would reveal the household's cash-flow dates. Part 2 also adds the benchmark
   XIRR on Insights.

## Consequences

- The benchmark is honest but not a TRI. If NSE or niftyindices publish a TRI file that a
  script can fetch, a new ADR can swap the source under the same kind.
- Backfill sends about 250 requests to NSE in total, once, spread over a week.
- Other indices (Bank, Midcap 150, …) come free if a later feature wants them.

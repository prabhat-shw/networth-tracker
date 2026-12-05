# ADR-0080 — Benchmark XIRR: the household's own flows, put into the Nifty 50

**Status:** Accepted · 2026-12-05 · issue #215 (part 2 of #30) · builds on [ADR-0077](0077-insights-this-year.md), [ADR-0079](0079-nifty-index-universe.md)

## Context

#30 asks for portfolio XIRR beside the Nifty 50 "over the same cash-flow dates". ADR-0079
stores one public all-indices file per trading day, with a year backfilled. To value flows
on their own dates, the client needs index closes on those dates. If it asked the server for
those dates, the server would learn when the household moved money.

## Decision

1. **Method: a mirror portfolio.** Take the portfolio's opening value at the window's opening
   snapshot and each portfolio flow (`bucketFlows` over `PORTFOLIO_BUCKETS`, ADR-0077), and
   "buy" the index with each at that day's close. A withdrawal "sells" at that day's close.
   The terminal value is the units held × the close on the window's last day. The benchmark
   XIRR is `xirr()` on the opening value, the same flows and that terminal value. A portfolio
   that ended exactly at that terminal value has exactly the benchmark's rate (tested).
2. **Maths boundary (ADR-0071 §3).** Index levels are decimal strings. Their ratios are
   dimensionless float64 growth factors, and the terminal value is the one money result,
   rounded half-up to the paisa once.
3. **Close on a date** (`closeOn`): the last close on or before it, which covers weekends and
   holidays. If that close is more than 7 days older, or the date comes before the series,
   there is no answer. The row then says the index history doesn't reach back yet. It never
   shows a made-up figure or NaN.
4. **Delivery: one whole series.** `GET /api/prices/benchmark` has no parameters. Every
   caller gets every stored Nifty 50 close (about 250 points, a few KB), with an ETag and
   `no-cache` (`src/server/price-series.ts`). It is built from the stored `index` files on
   each request, which is cheap at this size. The client fetches it when Insights opens
   (`useBenchmark`). It isn't cached in Dexie, so offline the row says it couldn't load.
5. **Placement.** It sits under the XIRR rows in the "Money-weighted return" card, as "Same
   money in the Nifty 50". The copy explains the mirror method and that the price index
   excludes dividends (about 1.3% a year), so it understates an index fund.
6. **Scope.** Household only, the portfolio set only, the same trailing year as ADR-0077. No
   per-bucket or per-member benchmark.

## Consequences

- No request names a date, an amount or a holding. Opening Insights is the only signal.
- Until the backfill covers the window's opening date (about a week after deploy), the row
  says the history doesn't reach back yet.
- Storing the series in Dexie for offline use is a small follow-up if wanted.

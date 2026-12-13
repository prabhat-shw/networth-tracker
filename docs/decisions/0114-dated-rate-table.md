# ADR-0114 — Dated rate table for declared-rate instruments

**Status:** Accepted · 2026-12-13 · issue #295 · builds on [ADR-0113](0113-m7-estimated-values.md), [ADR-0082](0082-post-tax-networth.md)

## Context

PPF, SSY and EPF earn whatever rate is declared for each period. NSC, KVP and SCSS lock the
rate declared on the day of purchase, which a record may not state. The accruals in #296
need these rates by date, offline, with no request.

## Decision

1. **Data, not logic:** `src/domain/rates/table.ts` holds `RATES`, mapping kind to
   `{ period, rows: { from, bps }[], through }`, oldest row first. As with `CAPITAL_GAINS`,
   a new declaration is a new row (and a later `through`) in a PR, never a code change.
   Kinds: `ppf`, `ssy`, `nsc`, `kvp`, `scss` (period `quarter`: Apr–Jun, Jul–Sep, Oct–Dec,
   Jan–Mar) and `epf` (period `fy`). FD and RD aren't covered: banks set their own rates, so
   the record's `interestBps` is the only source (ADR-0113 §5).
2. **Lookup:** `rateOn(kind, date)` returns `{ bps, period, carried }`, the row whose `from`
   is the latest on or before `date`. Rows hold only changes, so an unchanged quarter adds
   no row, only a later `through`. `periodOf(period, date)` gives each kind's period
   boundaries for #296's crediting.
3. **Carry-forward:** a date after `through` still gets the last rate, with `carried: true`.
   The caption then says the rate is assumed (ADR-0113 §5). `through` moves forward each
   quarter (small savings) or each year (EPF), even when nothing changes.
4. **Refusals:** a date before the first row returns `null`, so the estimate stays manual.
   A kind outside the table throws a `RangeError`, since that is a caller bug.
5. **How far back:** small savings from 1 Apr 2020 and EPF from FY 2008-09. Under ADR-0113
   §2 an estimate grows from the record's own `value` at its `asOf`, so rates before the
   base are never read: a PPF opened in 1995 needs only the rates since its last saved
   balance. A record whose base predates the table stays manual until its value is saved
   again. Older rows can be added by PR, each checked against its notification.
6. **Sources:** small savings come from the Ministry of Finance (DEA) quarterly office
   memoranda. Each change (Oct 2022, Jan 2023, Apr 2023, Jan 2024) was cross-checked in at
   least two reports of the notification, and `through` = 31 Dec 2026 is the OM of 30 Sep
   2026 (all unchanged). EPF comes from EPFO's "Rate of interest on PF accumulations since
   1952" (epfindia.gov.in) and its credit circulars, with FY 2025-26 at 8.25% and FY 2026-27
   not declared. Small-savings quarters from 2016 to 2019 conflict between secondary
   sources, which is the other reason the table starts in 2020.

## Consequences

- Each quarter's DEA notification (end of March, June, September and December) and each
  year's EPFO credit order needs a small PR, or captions turn to "assumed". STATE lists it as
  a recurring chore.
- Tests check that every row starts a period, rows are in order, and no row repeats the
  rate before it, so a bad edit fails CI.
- Rejected: fetching rates at run time (no public machine-readable feed, and a request per
  scheme would reveal holdings); storing a rate per quarter (noisy, and it hides real
  changes); reading the rate from user records (one wrong entry would affect every
  household).

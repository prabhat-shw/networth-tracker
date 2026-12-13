# ADR-0113 — M7 long-tail coverage: estimated values on read

**Status:** Proposed · 2026-12-13 · issue #303 · builds on [ADR-0064](0064-prices-and-valuation.md), [ADR-0076](0076-transaction-entry.md), [ADR-0063](0063-tax-lots.md), [ADR-0072](0072-home-dashboard.md)

## Context

Deposits, small savings, EPF, NPS, RSUs, money lent, chits and vehicles follow a known
schedule but are typed by hand and go stale; property and insurance can't be computed.

## Decision

1. **A third valuation source.** `Valuation` gains `{ source: "estimated"; value; basis;
   from; through; carried }`, where `basis` is `accrued`, `vesting`, `schedule` or
   `depreciated`. `valuation()` derives it on read, as it derives market values (ADR-0064),
   and never writes it back. `valuedItems` uses it, so Home, lenses, goals, snapshots and
   the timeline all follow.
2. **The base is the record's own `value` at its `asOf`.** Saving a value (passbook,
   statement, manual edit) moves the base, so a typed figure always wins on its day. There is
   no override flag. When a kind lacks the fields its estimate needs, it stays `manual`.
3. **Flows after the base come from legs** (ADR-0076): `in` legs dated after `asOf` add,
   `out` legs (withdrawal, repayment, payout) subtract. Earlier legs are already in `value`.
4. **The code is pure, in `src/domain/estimates/`**: `accrual.ts`, `vesting.ts`,
   `lending.ts`, `depreciation.ts`. Money is integer paise (`bigint` where a product can
   overflow). Each scheme rounds the way it does, and each kind's test uses a worked example
   whose source it cites.
5. **Rates:** fixed-rate instruments (FD, RD, NSC, KVP, SCSS) use the record's
   `interestBps`, locked at purchase. When it is blank they use the table's rate on
   `startDate`. PPF, SSY and EPF float, so they take each period's rate from the table. The
   table's shape, data and carry-forward rule are #295's ADR (ADR-0114 reserved). Past the
   last known period, `carried: true` makes the caption "rates after <period> assumed".
6. **New schema fields are optional only**, so stored records stay valid and nothing is
   migrated. `nps` becomes priced (`instrument` + `quantity`, one record per scheme). `rsu`
   gains `granted`, `cliffMonths` and `vestMonths`, and with `granted` set, vested units are
   derived. `moneyLent` gains `compounding` (`simple` by default, or `yearly`). `chitFund`
   gains `prizeMonth` and `prizeAmount`. `vehicle` gains `depreciation: { method:
   "declining" | "straightLine", rateBps }`.
7. **RSU:** unvested units stay outside net worth (UX §4.2), shown as "N unvested". A read
   never writes, so a vest only becomes a lot (cost = FMV on the vest date, ADR-0063) when
   the user confirms "Record N vested".
8. **Chit fund:** paid months are assumed to continue after `asOf`, capped at `monthsTotal`.
   Before the prize month, the value is the instalments paid. After it, the asset is ₹0, the
   prize sits in whichever account received it, and `valuedItems` adds the remaining
   instalments as a liability item on the same record.
9. **Vehicle:** with no curve the value stays manual. The add form pre-fills declining
   balance at 15% a year. Straight-line stops at ₹0, and declining balance never reaches it.
10. **Revalue reminders:** `realEstate`, non-term `insurance`, `valuable`, `unlisted`, and a
    `vehicle` with no curve get a Home nudge `revalue` once `asOf` is over 365 days old. It
    clears when the value is saved and joins the `MAX_NUDGES` ranking. The 30-day hygiene
    list (ADR-0078) is unchanged.
11. **NPS** (#297): universe kind `nps`, the whole daily NAV file downloaded like AMFI. If no
    public whole-file source exists, #297 is closed and NPS stays manual. A per-scheme
    request is never acceptable.

## Consequences

- Captions say "estimated" with their basis and date. No new request but the NPS file.
- Rejected: writing estimates back daily (sync churn, LWW conflicts), an override flag beside
  `value` (two truths), server-side accrual (plaintext), and a negative chit asset (it breaks
  allocation and share maths).

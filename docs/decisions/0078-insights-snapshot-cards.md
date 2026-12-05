# ADR-0078 — Insights snapshot cards: changes, hygiene, concentration, liquidity

**Status:** Accepted · 2026-12-05 · issue #200 · builds on [ADR-0070](0070-daily-snapshots.md), [ADR-0072](0072-home-dashboard.md), [ADR-0077](0077-insights-this-year.md)

## Context

UX.md §3.10 and §11.5–11.8 add cards to Insights that need little or no history: what
changed this month, data hygiene, concentration risk and the liquidity ladder. The records
carry `kind`, an optional free-text `institution`, the manual `asOf`, and goal allocations.
There is no employer field, and snapshots keep Household totals per bucket, not per account.

## Decision

1. **One input.** Each asset in net worth becomes a `Holding` (`src/domain/insights/shape.ts`,
   `holdingOf`): valued now (ADR-0068), with the price's date and staleness when a price
   valued it, the goal earmark capped at the value, and `source:code` for listed holdings.
   Household figures only, as in ADR-0077 §2.
2. **Liquidity ladder.** `LIQUIDITY_TIER` maps every asset kind to exactly one of five tiers
   (typed against the kind union, so a new kind fails to compile until placed), and the tiers
   sum to total assets. Beyond §11.5's table: deposits, bonds, crypto and foreign holdings go
   in "within a month"; insurance, small savings and employer benefits go in "locked", now
   labelled "until retirement or maturity"; vehicles, valuables and unlisted shares are
   "illiquid". Gold is shown at its price with a note about the resale discount. Broken
   deposits get a note about the penalty. No haircut is applied, so the figures stay
   reconcilable. The earmarked part of the "today" and "within a month" tiers is a foot-note.
3. **Concentration.** With no employer field, the employer is the `institution` on EPF,
   employer benefits and RSUs, matched case-insensitively. The card flags it when that name
   backs more than one kind. "Single stock" sums stock, US stock and RSU holdings by
   instrument key. Institutions are ranked by total, at most five, and the card states how
   much has no institution. Shares are basis points of total assets.
4. **What changed this month.** Snapshots have no per-account values, so the lines are
   buckets plus "Loans and cards" (signed as the effect on net worth). The baseline is
   Home's: the last point on or before a month ago (ADR-0072). The lines sum to the net
   change, and the card shows "come back" until such a point exists. Per-account movers need
   per-account values in snapshots, which would be a later schema change.
5. **Data hygiene.** A priced holding counts only when its file is stale (feed lag, which
   fixes itself). A manual value counts once its `asOf` is 30 days old (neglect, which only
   the user can fix). Rank by `days × value / total` (§11.8), a float used only for ordering.
   Show at most five, and count the rest.
6. **Failure isolation.** Each new card sits in a `CardBoundary` (a React error boundary) that
   replaces only that card with an inline `role="alert"` message.

## Consequences

- All four cards are pure, unit-tested functions. They make no network calls and add no new
  fields.
- Employer exposure depends on the user typing the employer as the institution. The card
  says so.
- The "This year" cards still compute in the page itself, so they don't get a boundary yet.
  Moving them into their own components is a small follow-up.

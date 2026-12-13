# ADR-0121 — A won chit's remaining instalments as a liability

**Status:** Accepted · 2026-12-13 · issues #315, #323 · builds on [ADR-0113](0113-m7-estimated-values.md) §8, amends [ADR-0117](0117-money-lent-and-chit-schedules.md) §6

## Context

ADR-0113 §8: after the prize, a chit adds no asset and its remaining instalments reduce net
worth. ADR-0117 §6 stopped the estimate at the prize month and left the typed value standing,
so a won chit kept counting as an asset. Net worth is summed in several places (`valuedItems`,
`buildSnapshot`, Home's `summarize`, Goals, Accounts), and none may show a negative asset.

## Decision

1. **`chitWon(d, today)`** in `src/domain/estimates/lending.ts`: `null` with no `prizeMonth`
   or before it; once `monthsPaid + n` reaches `prizeMonth`, paid months keep counting one per
   monthly anniversary of `asOf` (capped at `monthsTotal`) and
   `owed = (monthsTotal − paid) × instalment`, so it falls to ₹0 at the last month.
2. **The valuation carries it.** A won chit is `estimated`, `basis: "schedule"`, `value: 0`,
   with an optional `owed`. The typed value no longer stands after the prize: the prize money
   sits in whichever account received it, so counting it here would count it twice.
3. **One helper, `owedItems(asset, valuation)`**, turns `owed` into a liability item owned
   as the asset is (same owners and `includeInNetWorth`), so lenses split it by share. Every
   item builder appends it: `valuedItems`, `buildSnapshot` (so the timeline), Home's
   `summarize`, and Goals' `sources` (as an unearmarked liability, so Unallocated matches Home).
6. **Accounts (#323)** keeps the chit in Lending at ₹0 with "Won · ₹X of instalments left,
   under Loans & Debts", and lists a derived row "<name> · instalments left" in Loans & Debts
   (it opens the chit's form), so that section's total matches its rows.
4. **`prizeAmount` is not used** in the figure: what is owed is the instalments still to pay.
   It stays on the record for reference.
5. Buckets are unaffected (the asset is ₹0); the debt shows in liabilities only.

## Consequences

- No new field, no migration, no request; a record before its prize month is unchanged.
- Rejected: a stored liability record created at the prize (a second record to keep in step,
  and a write the user didn't ask for).

# ADR-0084 — Nominee gap alerts

**Status:** Accepted · 2026-12-06 · issue #31 · builds on [ADR-0016](0016-features-borrowed-from-other-apps.md), [ADR-0061](0061-nominees-field.md), [ADR-0078](0078-insights-snapshot-cards.md)

## Context

ADR-0016 accepted nominee gap alerts (from Pivot.Money) as #31; #25 added the optional
`nominees` list to every asset (ADR-0061). The issue asks for un-nominated assets weighted by
value as an Insights hygiene item, a per-asset badge, and a per-asset dismissal.

## Decision

1. **Pure ranking.** `nomineeGaps(holdings, dismissed)` in `src/domain/insights/nominees.ts`
   returns un-nominated assets in net worth, largest value first (ties by name), capped at 5
   with a `more` count; `total` sums every gap, the hidden tail included, and `dismissed`
   counts what the user waved off. `Holding` gains `nominated?: true` from `holdingOf`.
   `lacksNominee` is the same test for one record, used by the Accounts chip.
2. **Value, not value × age.** Unlike data hygiene, a missing nominee does not get worse
   with time; the money at stake is the whole weight.
3. **Exempt kinds.** Cash, wallets, valuables, money lent, security deposits and
   reimbursements have no registrar to file a nomination with; a will covers them. They never
   alert. Everything else (property and physical gold included: society and SGB nominations
   exist) does, and the user can dismiss the rest.
4. **Where it shows.** A "Nominees" card on Insights, after Data hygiene, in its own
   `CardBoundary`; a "No nominee" chip on each Accounts asset row. Not a Home nudge: the
   nudge list (ADR-0072) is for money that moves this month, and a nominee is paperwork.
5. **Dismissal is per device.** Dismissed record ids live in `localStorage`
   (`nwt.nomineeDismissed`). An id is random and reveals nothing, and nothing new is synced
   or sent, so no schema change and no new server surface. "Show again" clears them all.
   Adding a nominee clears the alert whether or not it was dismissed.

## Consequences

- A spouse's device still shows a gap the other member dismissed. If that grates, a
  synced, encrypted `nomineeWaived` flag on the record is the follow-up (a schema bump).
- Liabilities never alert: nominees are an asset's field (ADR-0061).
- Household view only, like the other Insights cards (ADR-0077 §2); the chip ignores the lens.

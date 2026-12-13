# ADR-0120 — Yearly revalue nudge

**Status:** Accepted · 2026-12-13 · issue #317 · builds on [ADR-0113](0113-m7-estimated-values.md) §10, amends [ADR-0072](0072-home-dashboard.md) §5

## Context

ADR-0113 §10 asks for a reminder at 365 days for values nothing can estimate: property,
insurance, valuables, unlisted shares and a vehicle with no curve. Home already ranks up to
three nudges (ADR-0072 §5), and Insights keeps a 30-day hygiene list (ADR-0078). Left open:
which records count, how many nudges they take, where they rank, and where they lead.

## Decision

1. **Which records** (`needsRevalue` in `src/domain/dashboard.ts`): `realEstate`,
   `valuable`, `unlisted`, `insurance` other than `term` (term cover is ₹0 by schema), and a
   `vehicle` without `depreciation`. Every other kind has a feed or an estimate.
2. **When:** the record's `asOf` is more than `REVALUE_DAYS` (365) days before today (IST).
   Saving a value moves `asOf`, so the nudge clears the same day with no extra state.
3. **Lens:** only records the lens member owns a share of; Household counts them all.
4. **One nudge, not one per record.** `revalueDue` sorts oldest first (then name); the nudge
   names the oldest and says how many more are due. Three stale flats must not push goals
   off a three-card rail.
5. **Rank:** after goals, before stale prices: Unallocated > goals > revalue > stale price.
   A revalue needs the user; a stale price fixes itself.
6. **Action:** "Update it" links to `/accounts#edit=<id>` (the fragment link from ADR-0089),
   so the record's id never reaches a server log. The date shows its year.
7. The 30-day hygiene list (ADR-0078) is unchanged; it ranks every manual value by age × share.

## Consequences

- Pure and on-device: no new field, no migration, no request.
- A record with no `asOf` change for a year but a recent edit to another field still nudges;
  `asOf` is the value's date, which is the point.
- `editOnAccounts` is now exported from `snapshot-cards.tsx` for Home to reuse.

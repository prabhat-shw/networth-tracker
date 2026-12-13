# ADR-0118 — Vehicle depreciation curve

**Status:** Accepted · 2026-12-13 · issue #300 · builds on [ADR-0113](0113-m7-estimated-values.md) §1, §2, §6, §9, [ADR-0115](0115-accrual-rules.md)

## Context

ADR-0113 §9 gives a vehicle an opt-in `depreciation: { method, rateBps }`, pre-filled as
declining balance at 15% a year, with straight line stopping at ₹0. It leaves open how time
is counted between anniversaries, what the caption says, and how the flat add form edits a
nested field.

## Decision

1. **Pure maths** in `src/domain/estimates/depreciation.ts`: `depreciate(base, from, to,
   curve)`, integer paise via `bigint`, rounded half-up to the paisa once.
2. **Clock:** months on the `asOf` anniversaries with a part month as `d / D` of its own
   days (`monthPosition`, as ADR-0115), so a full year is exact whatever its length.
3. **Declining balance** compounds on each anniversary, `base × (1 − r)^years`, and falls
   linearly within the year towards the next one. It is continuous, monotone and never
   reaches ₹0 below 100%. **Straight line** is `base × (1 − r × t)`, floored at ₹0.
4. **Valuation:** `basis` gains `"depreciated"`; a vehicle with a curve is `estimated`
   (`from` = `asOf`, `through` = today, `carried: false`), without one it stays `manual`.
   Caption: `estimated · depreciated from 8 Sep 2025` (with the year: a base is often older
   than a year). Home's estimate note names vehicles.
5. **Schema:** `rateBps` 1–10 000, `method` `declining` | `straightLine`; optional, so
   nothing is migrated.
6. **Form:** a spec key `group.part` (`depreciation.method`, `depreciation.rateBps`) edits
   one nested field: all parts or none, and a blank part beside a filled one is flagged as
   unreadable. A spec's `initial` fills a new record only, so editing a vehicle with no curve
   shows "None" and never adds one silently. The method list leads with "None".
7. **Split:** the Home `revalue` nudge (ADR-0113 §10) is #317, to keep this
   PR within the six-file budget.

## Consequences

- Saving a new value moves the base, so the curve restarts from it (ADR-0113 §2).
- Rejected: monthly compounding of the yearly rate (needs a fractional power, so floats),
  and whole-year steps only (a cliff on each anniversary reads as a bug on Home's delta).

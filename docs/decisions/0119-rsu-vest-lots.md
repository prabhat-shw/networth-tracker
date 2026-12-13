# ADR-0119 — RSU vests become tax lots at a cost the user confirms

**Status:** Accepted · 2026-12-13 · issue #312 · builds on [ADR-0113](0113-m7-estimated-values.md) §7, [ADR-0063](0063-tax-lots.md), [ADR-0064](0064-prices-and-valuation.md)

## Context

#298 derives an RSU's vested units from its grant on every read. A vest is a purchase for
tax, at the fair market value on the vest date, so each tranche should become a lot. A read
never writes (ADR-0113 §7), so the user confirms. The vest-date price is the problem: the
device keeps only the latest universe of each kind (ADR-0064), so the price on a past vest
date is not on the device, and asking a server for one symbol on one date would leak the
holding.

## Decision

1. **The cost is what the user types, per unit, in rupees**: the FMV from the employer's
   vest confirmation (or Form 16 perquisite line). It is prefilled with the latest price
   (× latest FX for a US listing), so a vest recorded the same week needs no typing.
   Rejected: using the latest price silently when "within a few days" of the vest (wrong by
   the move since, and wrong FX for US shares, whose FMV is converted at the vest-date rate);
   keeping a price history on the device (size, and still no history before install); a
   per-symbol historical query (leaks holdings).
2. **One lot per vest date.** `tranches(grant)` lists every vest: the tranches due by the
   cliff are one vest on the cliff date, and each tranche's units are `vestedUnits` on its
   date less the day before, so they add up to the grant exactly.
3. **Pending = vested units the lots don't hold.** `pendingTranches` walks the tranches
   oldest first against the units the record's lots already hold, so a partly held tranche
   is offered for the rest and a fully recorded grant offers nothing (re-recording adds
   nothing). Matching is by units, not by date, so lots typed by hand still count.
4. **Writing:** `recordVests` appends one lot per vest (`cost` = units × per-unit cost,
   rounded half-up to the paisa once) and moves the stored `quantity` to the lots' total and
   `unvested` to granted − that total, so the kind schema's "lots add up" rule holds.
5. **UI:** Accounts shows "Record N vested" under an RSU whose grant has pending units. Its
   sheet lists each vest date, its units and a cost-per-unit field; Record writes the record
   once, Cancel writes nothing. Bottom sheet on a phone, centred dialog on a wide screen.

## Consequences

- No new request and no new stored field; the lots are inside the ciphertext as before.
- Selling RSU units doesn't rewrite lots yet (ADR-0063 consequence); once a sell flow
  consumes lots, pending must count sold units too, or "Record N vested" would reappear.
- Valuation still prices the derived vested units, not `quantity`; recording only adds the
  cost basis that post-tax net worth (ADR-0082) needs.

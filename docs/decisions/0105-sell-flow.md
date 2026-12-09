# ADR-0105 — Recording a sell: FIFO lots, an `out` leg, a gain estimate

**Status:** Accepted · 2026-12-09 · issue #266 · builds on [ADR-0063](0063-tax-lots.md), [ADR-0062](0062-linked-transfers.md), [ADR-0076](0076-transaction-entry.md), [ADR-0082](0082-post-tax-networth.md)

## Context

Lots have been stored since M3, but nothing consumed them: selling units meant editing the
quantity by hand and the lots stopped adding up. M6 item 12 asks for "Record a sell" on a
priced holding that rewrites lots FIFO, drops the units and writes an `out` leg.

## Decision

1. **Pure `planSell(data, accountId, { units, date, amount })`** in `src/domain/sell.ts`
   returns the holding after the sell, the leg, the sold parts and their gains, or a
   problem: `noUnits`, `oversell` (more than held) or `beforeBought` (a sold lot was bought
   after the sell date). It never throws on input the form can produce and never makes a
   float: units are 10⁻⁸ bigints, money paise.
2. **The holding:** `quantity` drops; `lots`, when present, become `consumeFifo`'s
   remaining lots (the field is dropped when none remain, since the schema needs ≥1); with
   no lots only the units change. The manual `value` drops in the same proportion as the
   units (bigint, rounded down), so a holding without a price doesn't keep counting what was
   sold; a priced one is revalued from units anyway. `asOf` moves to the sell date if later.
3. **Selling everything keeps the record** at 0 units and ₹0, and hides "Record a sell" for
   it. Its legs and history keep pointing at a live record; the person can delete or edit
   the holding as usual. No automatic close: deleting would orphan the leg (ADR-0062).
4. **The leg** is `{ kind: "out", accountId: holding, amount: proceeds, date }` with the
   description "Sold N units". Proceeds are what was received after charges. It is a plain
   leg, not a transfer: which bank received the money is left to a later transfer entry or
   M6's transfer matcher (#268).
5. **Gain estimate per sold part:** proceeds split across sold parts by units (remainder on
   the last), then ADR-0082's `lotGain` with the sell date as "today": grandfathering,
   holding period by tax class, VDA losses counted as 0. `capital-gains.ts` now exports
   `lotGain` and `saleValues` for this. Labelled "an estimate, not tax advice". No lots → no
   estimate shown. Nothing is stored about the gain; realised gains for the FY stay a
   follow-up (ADR-0082).
6. **UI:** "Record a sell" beside "Add transaction" in the transactions sheet, for asset
   kinds with `quantity` (mutualFund, stock, usStock, crypto, rsu). Units (grouped input via
   `readQuantity`, ADR-0094), date, proceeds (`parseRupees`); a live preview of units left,
   each lot consumed with its term and gain, and the total. Save stays off on any problem;
   an oversell message shows as soon as units are typed. Fields stack on phones and sit in
   one row from `sm`. Focus moves to "Units sold" on open and back to "Record a sell" after
   Save or Cancel (ADR-0093 §4), inside the sheet's modal (`useModal`, ADR-0091).
7. **Save** writes the holding, then the leg, through `useRecordWriter`. They are two
   records (no cross-record transaction in sync); if the second write fails the form says
   so and the leg can be added by hand.

## Consequences

- Nothing new reaches the server: both writes are ordinary encrypted records.
- Editing or deleting the leg later doesn't restore the units or lots; undoing a sell is
  an edit of the holding. A sell history with undo would need the sold lots stored.
- RSU `unvested` units are untouched; only vested `quantity` can be sold.

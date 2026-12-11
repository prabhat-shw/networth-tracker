# ADR-0109 — Broker exports: holdings and tradebook rows

**Status:** Accepted · 2026-12-11 · issue #264 · details [ADR-0098](0098-m6-statement-import.md) §5–8, uses [ADR-0103](0103-statement-history-replay.md), [ADR-0106](0106-statement-drafts.md), [ADR-0108](0108-column-mapping-step.md)

## Context

A mapped Zerodha/Groww table (ADR-0108) still had no rows. Holdings exports name no investor
and no date. A tradebook has trades but no closing balance, and may not reach back to the
first trade. The import review already dedupes by instrument and adds only new legs.

## Decision

1. **Where:** `src/parsers/broker/holdings.ts` (`holdingsRows`, shared cell helpers) and
   `tradebook.ts` (`tradebookRows`), beside the CAS builders: pure, universes passed in.
   `statementOf(parsed, universes, today)` routes a mapped table by preset (bank: still
   refused until #265). Rows are numbered by their line in the file.
2. **Kind and instrument:** an `INF…` ISIN is a `mutualFund` (`amfi` → `nse` → `bse`, plan
   from the name, defaulted `regular`); any other row is a `stock`. A share goes by its ISIN in
   `nse` then `bse`. If neither lists it, Zerodha's symbol is the NSE code. If there is no
   symbol either, the ISIN is the code (as ADR-0106 does).
3. **Holdings rows:** `asOf` = today, owner `Me` at 100% (no question asked). The value is the
   export's current value, else quantity × last/closing price (`marketValue`, exact). The
   average cost is not used: there is no date, so no lot. Zero units → skipped; an unreadable
   quantity, or no value and no price → unmapped.
4. **Tradebook rows:** one row per ISIN (else symbol). The trades are replayed by
   `replayHistory` with opening units `0`, so the tradebook is **assumed to start at the first
   trade**. If a sale sells more than was bought, there are no lots and the review says why,
   but the legs remain. Each trade's amount = quantity × price (charges are not in the export).
   The row's quantity is the net units, the value is the net units at the last price, and
   `asOf` is the last trade's date. One unreadable trade makes its instrument unmapped
   ("Line N has an unreadable date"), because a missing trade would make the lots wrong.
   Net ≤ 0 → skipped.
5. **Order matters:** a record newer than the last trade (say, a holdings import today) is
   "older → skip", so its value and lots stay and only new legs are added. To get a
   tradebook's lots onto an existing holding, import the tradebook first, then the holdings.
   A holdings row never carries `lots`, so it keeps them.
6. `planOf` in `cas/drafts.ts` is now exported for the fund plan.

## Consequences

- Re-importing the same tradebook adds no record and no leg (tested).
- A sold-out instrument's legs are dropped with its skipped row; realised-gain legs for
  closed positions wait for a later issue.
- Rejected: asking for opening units per instrument (most users download from account
  opening; when they don't, the replay fails and says why); per-trade charges (not in the export).

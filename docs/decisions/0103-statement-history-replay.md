# ADR-0103 — Statement history replay: movement types, order and leg dedupe

**Status:** Accepted · 2026-12-09 · issue #259 · details [ADR-0098](0098-m6-statement-import.md) §6–7, uses [ADR-0063](0063-tax-lots.md)

## Context

ADR-0098 says a statement's transactions become lots (FIFO) and `in`/`out` legs, with a
reconciliation check and a leg fingerprint. It leaves open how dividends count, how
same-day rows are ordered, where the CAS mapping lives, and what reconciles.

## Decision

1. **Generic input.** `replayHistory({ movements, closingUnits, openingUnits? })` in
   `src/domain/import/history.ts` takes `Movement { date, type, units, amount, description? }`
   and knows no parser. Signs are ignored; the type gives the direction.
2. **Five types.** `buy` → lot (cost = amount) + `in` leg. `sell` → `consumeFifo` + `out`
   leg. `reinvest` (dividend reinvested) → a lot but no leg: the money never left the fund,
   so it isn't a contribution. `payout` (dividend paid out) → an `out` leg, no units: real
   cash back to the investor, which XIRR needs. `ignore` → nothing (stamp duty, STT,
   reversals, per ADR-0098).
3. **Order.** Movements sort by date, stably: same-day rows keep the statement's order. The
   registrar prints them in processing order, so reordering (say, buys first) could hide an
   oversell or invent one.
4. **Reconciles** only if opening units are 0 (or not given), no sell oversells, every unit
   count is valid, and the replay ends exactly at `closingUnits`, with at most 500 lots. Any
   failure → no lots, `reconciled: false`, a reason ending "lots need a statement from
   inception". Legs are produced either way.
5. **Legs** of amount 0 are dropped (the schema needs ≥ 1 paisa); descriptions are cut to
   120 characters. A zero-cost buy (bonus) still makes a lot.
6. **Grandfathering.** Statements carry no 31 Jan 2018 value, so lots bought by then have no
   `fmv2018`; a `notes` line tells the review to add it by hand.
7. **CAS adapter** `casMovements` lives in `src/parsers/cas/movements.ts`: the domain never
   imports parsers, and parsers already import domain types. A row missing the units or
   amount its type needs becomes `ignore`, so the replay fails to reconcile rather than
   inventing a figure. Broker tradebooks (#264) bring their own adapter.
8. **Leg dedupe** (`src/domain/import/legs.ts`): `legFingerprint(leg, accountId, occurrence)`
   = account | date | kind | amount | occurrence, where occurrence numbers identical legs in
   list order. `newLegs(existing, incoming, accountId)` returns the incoming legs whose
   fingerprint isn't already there (multiset): two equal same-day SIPs import as two, and a
   re-import adds none. Existing legs of another account are skipped.

## Consequences

- #260 puts `replayHistory`'s output into the draft's `history`, then filters the legs
  through `newLegs` before writing.
- Stamp duty is not added to a lot's cost (ADR-0098 leaves it out), so lot cost can be a few
  paise below the true cost; owners can edit lots by hand.
- A partial statement still gives XIRR its flows for the period, but no lots.

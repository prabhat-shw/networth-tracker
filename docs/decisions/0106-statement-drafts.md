# ADR-0106 — CAS statements as import drafts: rows, folio fingerprint, new legs

**Status:** Accepted · 2026-12-10 · issue #260 · details [ADR-0098](0098-m6-statement-import.md) §5–7, uses [ADR-0090](0090-import-resolve-dedupe.md), [ADR-0103](0103-statement-history-replay.md)

## Context

The CAS parsers (#257, #258) and the history replay (#259) exist. ADR-0098 §5 says folios and
demat ISINs become records, the fingerprint gains the folio, and an unknown ISIN still
imports. It leaves open where the mapping lives, what "unknown ISIN" stores, how a record
entered by hand without a folio matches, and how the review reports legs. #260 was split:
this is the pure part; the screen and the writer are #279.

## Decision

1. **The mapping lives with the parser** (`src/parsers/cas/drafts.ts`: `camsRows`,
   `depositoryRows`), since the domain never imports parsers. It takes the `Universes` as an
   argument and returns the review's `ImportRow[]`, numbered from 1 in statement order.
2. **Instrument:** the first universe whose `isins` lists the ISIN — `amfi` for a CAMS fund,
   `nse` then `bse` for a share, `amfi` then `nse` then `bse` for a demat fund (ETFs). An ISIN
   none lists keeps the ISIN as its code under the first source: valuation finds no price, so
   the statement's value stands. If a later universe lists it, the next import will not match
   that record (its code changed): the review shows a new row, which the user skips.
3. **Rows:** one `mutualFund` per CAMS scheme-in-folio, with its replayed `history`; lots go into
   `fields.lots` only when the replay reconciles. One record per demat ISIN, summed across
   the statement's accounts. A demat bond becomes a `bond` (`sgb` by name, else government for
   `IN0`–`IN8`, else corporate; `bondType` marked defaulted). Other ISINs, a folio with no ISIN,
   unreadable units or no value are `unmapped`; a folio emptied by the statement's end is
   `skipped` (its record, if any, keeps its last value).
4. **Plan** comes from the scheme name (`Direct` / `Regular`); unnamed is `regular`, defaulted.
   The AMC fills `institution` as a default, so an update never replaces the user's own.
5. **Owner:** the investor's name owns every row at 100%, so the review's per-name questions
   ask it once per statement. Joint holders are not read.
6. **Fingerprint:** a priced record with a folio adds `#FOLIO` (spaces dropped, upper-cased).
   When nothing matches that, a record of the same instrument *without* a folio matches, and
   the update adds the folio.
7. **Legs in the review:** `Existing` carries each record's legs (`existingOf` reads the
   transactions). Each draft row gets `legs`: all of them for a create, else `newLegs` against
   the matched record. `legWritesOf(review)` lists them per row, also for a row whose record
   is unchanged or newer, so a statement adds missing legs without rewriting the record.
   `writesOf` is unchanged.

## Consequences

- A re-import of the same CAS is "Up to date" with no legs; a later one adds only new legs.
- #279 (the screen): each `Write` carries its `row`, so the writer gives a created record's
  legs its new id; legs are written after every record. A row shows "N new transactions", its
  lot count (an update replaces the app's lots) or why there are none. A review with only
  legs to add offers "Add N transactions".
- Rejected: storing the ISIN on the record (a schema change for one import path); one record
  per demat account (the brief says per ISIN).

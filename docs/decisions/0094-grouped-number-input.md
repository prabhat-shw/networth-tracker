# ADR-0094 — Typed numbers: accept grouping commas, only where they group

**Status:** Accepted · 2026-12-08 · issue #239

## Context

Typing units as `1,850.442` disabled Save in the add/edit form with no reason shown: the
units parser in `features/add/fields.ts` took digits and one dot only. Indian users group
numbers both ways (`1,850.442`, `1,00,000`). Amounts went through `parseRupees`, which
dropped *every* comma and space, so `18,50` (a slip for 1,850? or 18.50?) silently became
₹1,850. Lots and the instrument picker's value check also tested units raw.

## Decision

1. **`ungroup(input)`** in `src/domain/money.ts` returns the typed number as a string with
   spaces dropped and commas removed **only if** they group the whole part, Western
   (`1,000,000`) or Indian (`1,00,000`, `12,34,567`); otherwise null. It never makes a float.
2. **`parseRupees` uses it.** `1,00,000` and `1,850.44` read as before; a misplaced comma
   (`18,50`, `1,2,3`) is no longer an amount: Save stays off rather than storing a guess.
3. **`readQuantity(input)`** in `src/domain/units.ts` = `ungroup` + the stored `QUANTITY`
   shape (≤15 whole digits, ≤8 decimals). The form's units field, tax lots (stored value,
   summary, invalid flag) and the instrument picker's value preview all read units through it.
   Grams use `ungroup` too. Stored values are always ungrouped.
4. **Accept, don't reject.** The issue preferred accepting grouped input; a field error for
   bad grouping is left to the form's existing invalid state.

## Consequences

- One rule for every typed number in the add flow; the interim-spreadsheet importer, which
  calls `parseRupees`, gets the stricter comma rule as well (spreadsheet numbers carry no
  commas; text cells with sloppy commas now land in its "unmapped" review list).
- Percent fields are unchanged (never grouped).
- Tests: `money.test.ts` (`ungroup`, grouped `parseRupees`), `units.test.ts` (`readQuantity`),
  and a form test saving `1,850.442` units and `1,00,000` rupees.

# ADR-0102 — NSDL/CDSL CAS: parsing rules

**Status:** Accepted · 2026-12-09 · issue #258 · builds on [ADR-0098](0098-m6-statement-import.md) §2, §4–5, follows [ADR-0100](0100-cams-cas-parsing-rules.md)

## Context

`parseDepository(lines, kind)` (`src/parsers/cas/depository.ts`) turns the `PdfLine[]` of a
depository CAS into demat holdings by ISIN and non-demat fund folios. The layouts are only
known from public samples and the fixtures are synthetic, so the reading rules are written
down here for the owner to check against real NSDL and CDSL statements locally.

## Decision

1. **Line roles, in order:** the statement date (first `DATE to DATE` → its end, else
   `as on DATE`; `DD-Mon-YYYY`, `DD-MM-YYYY` or `DD/MM/YYYY`), noise (`Page n of m`, the
   title), the investor, an account line, a line holding an ISIN (a row), else a heading,
   a total, a column header or a wrapped name.
2. **Accounts:** `DP ID: … Client ID: …` or a 16-digit `BO ID`. `IN` + 6 digits is NSDL,
   8 digits or a BO ID is CDSL (an NSDL CAS lists CDSL accounts too, so `kind` isn't used).
   An account seen again (summary page) is the same one. Only the last four characters of
   each id are kept, as with the PAN.
3. **Sections:** an account line or a heading (`Equities`, `Mutual Funds`, `Corporate
   Bonds`, `Government Securities`, …) means holdings; `Mutual Fund Folios` or `Units held
   with MF/RTA` means non-demat folios, where a line ending `Mutual Fund` is the AMC; a
   `Transactions` heading skips rows until the next heading. A row holding a date is a
   transaction and is skipped anywhere.
4. **Rows by cells:** the ISIN is taken out; cells of numbers are figures, `-`/`N.A.` are
   blanks, others are the name (joined). In folios, the first folio-shaped cell (letters
   and digits, maybe `/ nn`, no `,` or `.`) before any figure is the folio number. After a
   column header naming `Symbol`, the first text cell is the symbol and is dropped.
5. **Which figures:** quantity × price = value decides it, not column positions: the
   rightmost value with a price before it and the nearest quantity before that whose
   product is within ₹1 or 0.05%. This skips the face value, free/pledged balances, total
   cost, P&L and returns. Two figures that don't agree read as quantity and value. Anything
   else is a reason. Products are bigint (`toUnits`), never floats.
6. **Kind from the ISIN,** else from the section heading: `INF` → mutualFund (ETFs too);
   `IN9` or `INE` with security type `01` → equity; `INE` type `07` or a government issuer
   `IN0`–`IN8` → bond; else the heading's kind, else `other`.
7. **Wrapped names:** up to two text-only lines on the same page whose first cell starts
   within 15 pt of the row's name cell continue the name.
8. **Totals** (`Sub Total`, `Total`, `Grand Total`) must print one of: the sum since the
   last total, since the last heading, of the account, or of the statement; else a reason.
9. **Reasons are shape-only** (`Holding on line 14: …`, `Folio 2: no folio number`); a
   throw becomes one generic reason.

## Consequences

- Prices and NAVs stay strings as printed; quantities are ≤ 8 dp strings; values are paise.
- The investor name comes from a `Name:` tag, the text before `PAN:`, or the last
  all-capitals line before a lone PAN line: the weakest rule here, owner to check.
- Rules 3–8 are guesses from public samples until the owner checks real statements.

# ADR-0100 — CAMS/KFintech CAS: detection and parsing rules

**Status:** Proposed · 2026-12-09 · issue #257 · builds on ADR-0098 (M6 statement import, on the M6 brief branch)

## Context

`src/parsers/cas/` turns the `PdfLine[]` of a CAMS + KFintech detailed CAS into folios
and transactions. The layout is only known from public samples, and fixtures must be
synthetic, so the reading rules are written down here for the owner to check against a
real statement locally.

## Decision

1. **Detection** reads the top 60 lines of the first page only. A depository's own name
   wins (`NSDL Consolidated Account Statement` / `National Securities Depository` → nsdl;
   `CDSL Consolidated …` / `Central Depository Services` → cdsl); both on one line →
   unknown. Otherwise `Consolidated Account Statement` plus an RTA word (CAMS, Computer
   Age Management, KFin Technologies/KFINTECH, Karvy) → cams. Anything else → unknown.
2. **One entry per scheme in a folio** (an ISIN), carrying its folio number: a folio with
   two schemes gives two entries, which is what becomes one record each.
3. **Line roles, in order:** the period (`DD-Mon-YYYY To DD-Mon-YYYY`, first one), noise
   (`Page n of m`, the title, column headers, `(INR)`, the period again — so page breaks
   mid-folio are skipped), the line after `Email Id:` (investor name), `Folio No:`, a
   line ending `Mutual Fund` (AMC), a line holding `ISIN:` (scheme start), `Opening Unit
   Balance`, `Closing Unit Balance`, a transaction (starts with a date). The line after a
   folio line is the holder's name and is not part of the scheme name.
4. **Scheme name:** text before `ISIN:`, joined with up to two earlier lines when it wraps,
   back to one starting with a scheme code (`B92Z-`, letters and digits with ≥1 digit),
   which is stripped. Lines between `ISIN:` and the opening balance (a wrapped `Registrar
   :`, nominees) feed the ISIN and registrar only. KARVY/KFIN read as KFINTECH.
5. **Transactions:** trailing figures need a decimal point (so `Instalment 3/12` stays in
   the description). Four figures = amount, units, NAV, balance; one = cash only (stamp
   duty, STT, payout); none = a note, skipped; two or three = a reason. Parentheses or `-`
   mean negative; amount and units keep the printed sign. Amounts become paise via
   `parseRupees`, units stay strings (≤ 8 dp, `QUANTITY`).
6. **Type from the description,** first match wins: stamp duty → `stampDuty`; STT →
   `stt`; reversal/rejection/TDS → `other`; dividend/IDCW → `dividendReinvest` if
   "reinvest" else `dividendPayout`; switch/lateral shift/STP → in or out from the word
   after it, else "from" = in / "to" = out, else the units' sign; redemption/withdrawal/SWP
   → `redemption`; SIP/systematic/instalment → `sip`; purchase/subscription/NFO →
   `purchase`; else `other`.
7. **Closing:** units, NAV + date, total cost and market value are read from the closing
   line or the next lines when it wraps. A last transaction balance that disagrees with
   the closing units is a reason (no float compare: `toUnits`).
8. **Reasons are shape-only** (`Scheme 2: no ISIN`, `Line 14: …`); the PAN is kept as its
   last four characters only; any throw becomes one generic reason.

## Consequences

- The summary CAS (no transactions, tabular) is not read; it gives "no scheme found".
- Lines are taken in the order `readPdf` (#256) returns them; the local `PdfLine` in
  `cas/lines.ts` is swapped for `@/parsers/pdf` once that merges.
- Rules 3–6 are guesses from public samples until the owner checks a real statement.

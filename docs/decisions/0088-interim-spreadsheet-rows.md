# ADR-0088 — Interim spreadsheet rows → record drafts

**Status:** Accepted · 2026-12-06 · issue #220 (part 2 of #190) · builds on [ADR-0083](0083-xlsx-reader.md), keeps [ADR-0070](0070-daily-snapshots.md)

## Context

#190 imports the interim net-worth spreadsheet (template of 2026-11-01). #219 reads the
`.xlsx` into string grids; this part turns each `Holdings` row into a draft record. The
issue left two questions: should `Monthly totals` seed the M5 timeline, and should the
template move into the repo? Parsers must not import UI code, but the kind labels and
`parseRupees` lived in `src/features/add`.

## Decision

1. **Moved to the domain.** Kind labels → `src/domain/records/kind-labels.ts`
   (`ASSET_LABEL`, `LIABILITY_LABEL`, `kindByLabel`: label or app key, any case/spacing);
   `parseRupees` and `parsePercent` → `src/domain/money.ts`. `features/add/kinds.ts`
   re-exports the two parsers so the forms' imports stay put.
2. **`src/parsers/interim/holdings.ts` — `readHoldings(workbook, { today })`** returns one
   entry per non-blank row: `draft`, `skipped` (`EXAMPLE —` rows) or `unmapped` with every
   reason. Columns are found by header (letters and digits, any case) within the first 10
   rows; `Name`, `Type`, `Current value ₹` are required, the rest optional; `Side`,
   `Bucket`, `Check` are ignored. No `Holdings` tab or header → `InterimError`.
3. **Template version 1.** A `Template version` cell in `Lists` (value to its right) must say
   `1`; the 2026-11-01 template has none, so absence means 1. Any other version is refused.
4. **Cells by string arithmetic** (`cells.ts`): a number cell is the shortest text of a
   double ("1.5E+7", or formula noise "0.30000000000000004"), so `decimalCell` expands
   exponents and rounds half-up to the field's places (₹ 2, units 8, grams 3, % 2) on
   strings and BigInt, then `parseRupees`/`parsePercent` read it. Never a float.
   Dates: an Excel serial, ISO, or day-first text (never month-first). Blank `As of` → today.
5. **Values are positive**; a liability is the amount owed. A negative value is a reason.
6. **Owners** (`owners.ts`): `Me 50; Asha 50` (`;` or `,`, optional `%`) → names + basis
   points; blank → `Me` 100%; one name alone → 100%. Shares ≠ 100%, a missing share or a
   repeated name is a reason. Names are not matched to members here (#222 asks, never guesses).
7. **Kind fields** (`kind-fields.ts`) are read from each kind's Zod schema, so they cannot
   drift: a column fills the first field the kind has (`Units` → `quantity`/`units`;
   `Maturity date` → `maturityDate`/`expectedBy`/`repayBy`; `Start date` →
   `startDate`/`vestingStart`; `Who` → `counterparty`/`beneficiary`; `Source`+`Code` →
   `instrument`, source checked against the kind, defaulting to its first). A filled column
   the kind lacks is listed in `ignored`. A required field with no value takes the form's
   default — a choice's first option (listed in `defaulted` to confirm in review), a switch
   off, an empty list — or is listed in `missing` for the review step to ask.
8. **`Monthly totals` is not imported.** ADR-0070 starts history at the first snapshot; the
   totals are household-only (no member or bucket split), so they could not feed the lens
   or composition and would need an "imported" mark everywhere. Revisit after v1 if asked.
9. **The template stays outside the repo for now.** Labels come from `kind-labels.ts` and
   fields from the schemas, so drift shows up as an `Unknown type` reason, not lost data.
   Generating the template would need an xlsx writer; file it only if drift bites.

## Consequences

- #222 resolves names (owners, goal), runs a `prepareWrite` dry run and dedupes; #223 shows
  `unmapped`, `defaulted`, `missing` and `ignored` in the review screen.
- An `Interest %` cell formatted as a percentage stores 0.071 for 7.1%; the template uses
  plain numbers, so it is read as typed.

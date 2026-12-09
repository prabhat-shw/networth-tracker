# ADR-0101 — CSV reader and statement header presets

**Status:** Accepted · 2026-12-09 · issue #261 · details [ADR-0098](0098-m6-statement-import.md) §8–9 (M6 brief), follows [ADR-0083](0083-xlsx-reader.md)

## Context

M6 imports broker and bank CSVs on-device. A CSV is the simplest hostile file we read, but
bank exports are messy: preamble lines above the header, `;` or tab delimiters, quoted
narrations with commas, Indian grouping, and dates whose order a guess can't settle.

## Decision

1. **`readCsv(text | bytes, { caps?, delimiter? })` (`src/parsers/csv.ts`)** returns
   `{ rows: string[][], delimiter }`, rectangular like `readXlsx`, so CSV and XLSX share the
   mapping. Strict RFC-4180: `"…"` fields, `""` escapes, line ends inside quotes, CRLF/LF/CR.
   A quote inside an unquoted field, text after a closing quote and an unterminated quote are
   **errors**, not repaired: a silently mis-split row would import wrong amounts.
2. **Bytes must be UTF-8** (`TextDecoder` with `fatal`); a BOM is dropped. Legacy code pages
   are refused rather than decoded into mojibake.
3. **Delimiter:** the most frequent of `,` `;` tab, outside quotes, on the first non-empty
   line that has any (preamble lines often have none); `,` on a tie. A caller may fix it.
4. **Caps (`CSV_CAPS`):** 20 MiB of UTF-8, 100k rows, 200 columns, checked while parsing.
   Trailing blank lines are dropped; inner blank lines stay, so row numbers match the file.
5. **Errors are `CsvError` with a `code`** (`too-large`, `too-many-rows`,
   `too-many-columns`, `not-utf8`, `unterminated-quote`, `stray-quote`) and a message naming
   only a line number or a cap, never the file's text.
6. **Presets (`src/domain/import/mapping.ts`, pure):** `PRESETS` lists Zerodha holdings
   (Kite and Console names), Zerodha tradebook, Groww holdings, a bank layout (Date /
   Narration / Debit / Credit, optional Balance, Value Date, Ref) and a bank layout with one
   Amount column and an optional Dr/Cr column. Each field has aliases (Description,
   Particulars, Remarks; Withdrawal Amt., Withdrawal Amount (INR), Dr; …).
7. **Matching is exact after `normaliseHeader`** (NFKC, lower case, every run of non-letters
   and non-digits → one space). No fuzzy matching: a near miss goes to the mapping step,
   never to a wrong column. A column serves one field; aliases are tried in field order, so
   "Value Date" never becomes the transaction date.
8. **`matchPreset(rows)`** scans the first 20 rows; the first row where any preset has all
   its required fields is the header, and the preset mapping the most columns there wins
   (list order breaks ties). Rows above it are preamble and are never hashed or kept.
9. **`headerKey(headerRow)`** = FNV-1a 64 (hex) over the normalised cells, trailing blanks
   dropped. It is a device-local lookup key for a saved mapping, not a security control, so
   a sync hash suffices; header names are not user data (ADR-0098 §9).
10. **Cells (`statement-cells.ts`):** `parseDate(raw, format)` takes one of DD/MM/YYYY,
    DD-MM-YYYY, DD/MM/YY (2000–2099), YYYY-MM-DD, DD-Mon-YYYY, DD Mon YYYY, ignores a
    trailing time, and refuses impossible days (31/02). MM/DD is never offered.
    `parseAmount` → signed paise through `parseRupees` (Indian or Western grouping, `₹`/`Rs.`,
    `-`, `(…)`, trailing Dr/Cr); blank or `-` → `undefined`, junk → `null`. `drCrSign` reads
    an indicator column.

## Consequences

- Turning rows into drafts and legs is #264/#265; the mapping step UI is #263.
- Some real exports will be refused (stray quotes, non-UTF-8). The error says why, and the
  owner checks presets against their own files locally; tests are synthetic (ADR-0098 §11).
- Rejected: a CSV library (a dependency for ~150 lines); lenient quote repair; guessing the
  date order from the data; SHA-256 for `headerKey` (async, and nothing to protect).

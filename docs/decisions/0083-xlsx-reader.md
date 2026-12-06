# ADR-0083 — Reading .xlsx on-device with no dependency

**Status:** Accepted · 2026-12-06 · issue #219 (part 1 of #190) · builds on [ADR-0015](0015-agpl-licence.md)

## Context

#190 imports the interim net-worth spreadsheet, an `.xlsx`. Statements and spreadsheets are
parsed on-device and never touch the network (CLAUDE.md). An `.xlsx` is a ZIP of XML parts.
The only unzip we had, `src/server/unzip.ts`, is server-only (`node:zlib`) and reads only
the first entry. Any new dependency must be AGPL-3.0-compatible (ADR-0015) and is code that
runs on a hostile file next to the household's decrypted data.

## Options

- **SheetJS (`xlsx`).** Apache-2.0 and reads everything, but npm's build is stale with
  known advisories; current builds ship only from its own CDN. Large, for cell text alone.
- **fflate (MIT) + our own XML.** A good small unzip, but a dependency the platform covers.
- **No dependency (chosen).** `DecompressionStream("deflate-raw")` is in every target browser
  and Node ≥24 (the unit suite tests the same code); the XML is four part types, ~400 lines.

## Decision

1. **`src/parsers/zip.ts` — `readZip(bytes, caps)`** reads every entry through the central
   directory: stored (0) or deflated (8). Caps (`ZIP_CAPS`): ≤ 2,000 entries, ≤ 32 MiB
   inflated per entry, ≤ 64 MiB in total. They are checked against the headers *and* while
   inflating, so a lying header or zip bomb stops at the cap. An inflated size that differs
   from the directory is an error. CRCs are not checked (size + deflate framing suffice).
2. **Refused with a clear `ZipError`:** not a zip, empty, encrypted entries (flag bits 0/6),
   ZIP64, multi-part archives, other compression methods, corrupt or truncated data.
3. **`src/parsers/xml.ts`** is a strict tokenizer, not a general parser, with no `DOMParser`.
   Only the five predefined entities and numeric references; DTDs are refused (no entity
   expansion); tags must balance; namespace prefixes are dropped.
4. **`src/parsers/xlsx.ts` — `readXlsx(bytes)` → `{ sheets: { name, rows }[], date1904 }`.**
   It reads `xl/workbook.xml`, then `xl/_rels/workbook.xml.rels` to find each sheet's part,
   then `xl/sharedStrings.xml` (optional) and each sheet's `<c>` cells. Sheets come in
   workbook order. Rows are a rectangular `string[][]` with `""` for blanks. Cell
   references (`AB12`) place cells, so skipped cells and rows stay blank.
   - Numbers stay as their literal text. Money stays a string here, and the importer (#220)
     converts it to paise, never through a float.
   - Shared (`s`) and inline strings (rich runs joined, phonetic runs dropped); booleans as
     `TRUE`/`FALSE`; formulas give their cached value; errors their text (`#N/A`). Styles,
     number formats, merged cells, comments and charts are ignored.
   - A grid may span ≤ 2,000,000 cells, padding included, so one far-away reference cannot
     allocate a huge sheet. Out-of-range references are refused.
   - Failures are an `XlsxError` (missing part, malformed XML, bad reference); container
     failures stay `ZipError`.
5. **Dates: `excelSerialToIso(serial, date1904?)`.** The 1900 system keeps Lotus 1-2-3's
   leap-year bug: 1 = 1900-01-01, 61 = 1900-03-01; 60 is the fictitious 1900-02-29, so it
   returns `null`, as does anything that isn't a date (≤ 0, past 9999-12-31, non-numeric).
   Fractions (time of day) are dropped. The 1904 system is read from `workbookPr`.
6. Tests build workbooks in code (`zip-fixture.ts`); no binary fixture or household data.

## Consequences

- No new dependency, licence question or CDN in the import path.
- Only `.xlsx` (Office Open XML) is read. `.xls` (BIFF), `.xlsb`, `.ods` and
  password-protected workbooks are refused. The import UI should say to "save as .xlsx".
- Not yet run in a Web Worker (SECURITY.md's parser control); #220–#223 decide where.

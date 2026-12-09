# ADR-0098 — M6 statement import: PDF engine, contracts, lots and legs

**Status:** Proposed · 2026-12-09 · issue #255 · builds on [ADR-0083](0083-xlsx-reader.md), [ADR-0090](0090-import-resolve-dedupe.md), [ADR-0092](0092-import-review-screen.md), [ADR-0063](0063-tax-lots.md), [ADR-0076](0076-transaction-entry.md)

## Context

M6 imports CAS PDFs, broker CSVs and bank statements, the most sensitive files the app
touches. The interim `.xlsx` import (#190) already has a worker, a pure review and a writer.

## Decision

1. **PDF engine: `pdfjs-dist`** (Apache-2.0, which is AGPL-compatible), for text only. It
   runs inside the one-shot parse worker (ADR-0092) with `isEvalSupported: false`, no
   `cMapUrl`, no `standardFontDataUrl` and no font faces, so it makes no request. Nothing
   is rendered. Caps: 20 MiB, 300 pages, 30 s.
2. **Contract:** `readPdf(bytes, password?)` returns `PdfLine[]`, where `PdfLine` is
   `{ page, y, cells: { x, text }[] }` (items grouped by baseline, sorted by x; `lineText`
   joins them). Format parsers are pure over `PdfLine[]`, so their tests never load pdf.js.
3. **Password:** the page asks for it and passes it to the worker with the bytes, and it is
   gone when the worker ends. It is never stored, logged or put in an error; the only errors
   it causes are `needs-password` and `wrong-password`.
4. **Detection:** `detectStatement(lines)` returns `cams` (the joint CAMS + KFintech CAS),
   `nsdl`, `cdsl` or `unknown`. An unknown PDF is refused (no generic fallback).
5. **Rows:** a CAS fund folio becomes one `mutualFund` record, and a demat ISIN becomes one
   `stock` or `mutualFund` record. The instrument comes from the universe's `isins` map. An
   unknown ISIN still imports, valued from the statement. The dedupe fingerprint gains the
   folio (kind + instrument + folio). A CAS belongs to one PAN, so the owner is asked once
   per statement.
6. **History (pure, `domain/import/history.ts`):** a purchase, SIP or switch-in becomes a
   lot (cost = amount) and an `in` leg. A redemption or switch-out runs `consumeFifo` and
   becomes an `out` leg. Stamp duty and STT lines are left out. If the replay doesn't end at
   the closing units, no lots are written, and the review says that lots need a statement
   from inception. The legs are still written.
7. **Leg dedupe:** the fingerprint is account + date + kind + amount, plus a same-day index.
   A re-import only adds legs. It never edits or deletes one.
8. **CSV (`parsers/csv.ts`):** strict RFC-4180. It strips a BOM, sniffs `,` `;` or tab, and
   caps input at 20 MiB, 100k rows and 200 columns. It returns `string[][]`, like
   `readXlsx`, so CSV and XLSX statements share the mapping.
9. **Header presets (`domain/import/mapping.ts`):** a normalised header row is matched
   against Zerodha holdings and tradebook, Groww holdings, and a generic bank layout (Date /
   Narration / Debit / Credit / Balance, plus common bank aliases). An unknown header gets a
   mapping step, saved on the device under a hash of the header line (column names aren't
   user data), which asks for the date format (DD/MM/YYYY by default).
10. **Bank statements** write legs onto an existing `bankAccount` that the user picks, and
    never create a record. The last Balance cell updates the account's value and `asOf`. The
    narration becomes the leg's `description`, cut to 120 characters.
11. **No network, synthetic fixtures:** parsers and the worker never fetch, and the
    E2E asserts it. The repo is public: tests use synthetic statements only, never real
    ones (even redacted). The owner checks each parser on their own files locally.

## Consequences

- The review and writer carry statements as well, through one new draft field, `history`
  (lots and legs). XIRR (ADR-0077) gets real dated flows.
- Out of scope: attachments (ADR-0052 put them in M6, but they need encrypted blob storage,
  so the owner places them), Account Aggregator, email auto-fetch and binary `.xls`.
- Rejected: server-side parsing (plaintext on the server); our own PDF tokenizer (pdf.js
  already handles compression, encryption and CID fonts); lots from the closing units only
  (they would invent costs and dates).

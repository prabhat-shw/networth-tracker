# ADR-0107 — Import screen reads PDF and CSV: routing, password step, honest refusals

**Status:** Accepted · 2026-12-10 · issue #262 · details [ADR-0098](0098-m6-statement-import.md) §3–4, extends [ADR-0092](0092-import-review-screen.md), uses [ADR-0099](0099-pdf-reader.md), [ADR-0101](0101-csv-reader-header-presets.md), [ADR-0106](0106-statement-drafts.md)

## Context

`/import` read only the interim `.xlsx`. The PDF reader, the CAS parsers, their row builders and
the CSV reader exist. ADR-0098 settles that a protected PDF asks for its password and that an
unknown statement is refused, but not where rows are built, how the password travels, or what
a CSV does before the mapping step (#263) and the broker/bank rows (#264, #265) exist.

## Decision

1. **Route by extension, then by content.** `formatOf(name)` takes `.xlsx`, `.pdf` or `.csv`
   (case-blind) and refuses anything else before reading. The one-shot worker reads the
   format named; a PDF is then routed by `detectStatement` (`cams` → `parseCams`, `nsdl`/`cdsl`
   → `parseDepository`), and `unknown` is refused with "isn't a statement the app can read".
2. **The worker parses; the page builds rows.** The worker answers with a `Parsed` value
   (`holdings` rows, a `cams`/`depository` statement, or a CSV's matched `preset`), and pure
   `statementOf(parsed, universes)` (`src/features/import/statement.ts`) builds the review rows
   with `camsRows`/`depositoryRows`. The price universes stay on the main thread: they are
   large, and the worker never needs prices.
3. **Password step.** A `needs-password` or `wrong-password` `PdfError` comes back as a typed
   reply; the page keeps the `File` and shows `PasswordStep`. The password lives only in that
   field's state, is emptied as it is sent, and goes to a fresh worker as one message field;
   a wrong one shows "That password doesn't open this PDF" in place with the field focused.
   Nothing about the password is logged, kept or put in a URL.
4. **CSV, until #263–#265:** the worker reads it (`readCsv`) and matches presets only. A known
   layout is refused by name ("Recognised as “Zerodha holdings”, but importing this layout
   isn't available yet"); an unknown one says its columns aren't recognised. No rows are made.
5. **Copy per source.** Rows carry a `Source` (`spreadsheet` | `statement`): a statement's
   "Can't import" row says to add it by hand or choose a newer statement, not to fix a
   spreadsheet; an empty statement says it lists no holdings.
6. `src/parsers/cas/lines.ts` now takes `PdfLine`/`PdfCell` from `@/parsers/pdf/lines` and
   keeps its own tolerant, whitespace-collapsing `lineText`.

## Consequences

- One file input accepts all three formats; the 20 MiB cap and 30 s timeout apply to each.
- Rows are built from the universes as they are at read time; a fund whose ISIN no universe
  lists keeps the ISIN as its code (ADR-0106).
- #263 replaces the CSV refusal with the mapping step, and #264/#265 turn mapped rows into
  drafts and legs through `statementOf`.

# ADR-0092 — Import review screen and parsing in a worker

**Status:** Accepted · 2026-12-06 · issue #223 (part 4 of #190) · builds on [ADR-0083](0083-xlsx-reader.md), [ADR-0088](0088-interim-spreadsheet-rows.md), [ADR-0090](0090-import-resolve-dedupe.md)

## Context

Parts 1–3 read the interim `.xlsx`, map rows to drafts, resolve names and plan dedupe. The
screen must show all of it, take the user's answers and write nothing before a confirm.
SECURITY.md lists "parsed in a Web Worker" as the control for a hostile statement file, and
ADR-0083 left open where the XLSX parser runs.

## Decision

1. **Parsing runs in a one-shot module Web Worker** (`features/import/parse.worker.ts`,
   `new Worker(new URL(…, import.meta.url), { type: "module" })`, supported by Turbopack and
   Vite). The page checks the name (`.xlsx`) and size (≤ 20 MiB), transfers the bytes, and
   ends the worker after one answer or 30 s. A hostile or huge file can't freeze the page
   or reach the key session, DOM or React state; a hang is killed. The worker never fetches
   or logs; errors cross back as the parsers' shape-only messages.
2. **The file lives only in component state.** No upload, no URL or query string, no
   storage; the route takes no search params. Locking unmounts the page and drops it.
3. **The review is pure** (`domain/import/review.ts`): `review(rows, household, existing,
   choices)` is recomputed on every choice. Choices are per **name** (an owner answer or a
   goal choice applies to every row naming it), per-row skips, and a pick for `ask` rows
   (an existing record, or "add as new"). `householdOf(typed, me)` takes member profile names
   and goal names; `writesOf` lists the creates and updates.
4. **Goals:** an unknown goal name defaults to "create it" and asks only a target ₹ and date;
   the rest takes the goal form's defaults (custom, priority 3, default inflation/return,
   owned by the importer). The user may instead pick an existing goal or "don't earmark".
   An ambiguous goal name must be picked.
5. **What can be fixed in-app and what can't.** Names, goals, duplicates and skips are
   answered on screen. A row the parser couldn't map, or one missing a required field, is
   shown with its reasons and fixed in the spreadsheet, then the file is picked again (or
   the row is left out). Defaults the parser filled in and ignored columns are shown, not
   asked: they can be edited after import.
6. **Updates ignore owner/goal answers**: they keep the app's owners and earmarks (ADR-0090),
   so only their own dry run can block them.
7. **Writing** (`use-import-writer.ts`): new goals first (only those used by included new
   rows), then the review is rebuilt with the real goal ids and each row is saved through
   `useRecordWriter` (`prepareWrite`; updates pass the stored record). A failure part-way
   leaves what was saved; picking the file again skips it by dedupe.

## Consequences

- One confirm writes everything; the sync engine carries it to other members as usual.
- Editing a missing field in the app before import would need per-kind inputs in the review;
  not built (the file is the place to fix it).
- Statement imports (M6) can reuse the review and writer with their own parser + worker.

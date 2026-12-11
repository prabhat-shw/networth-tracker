# ADR-0108 — Column mapping step for unknown CSV/XLSX headers

**Status:** Accepted · 2026-12-11 · issue #263 · details [ADR-0098](0098-m6-statement-import.md) §9, uses [ADR-0101](0101-csv-reader-header-presets.md), extends [ADR-0107](0107-import-screen-pdf-csv.md)

## Context

ADR-0101 matches a CSV header against presets exactly and gives `headerKey` for a saved
mapping. Bank presets have no fixed date format, and any header the presets miss had no way
in. ADR-0098 §9 says an unknown layout is mapped once and saved per device under a hash of
its header line.

## Decision

1. **Tables, not presets, leave the worker.** A CSV, or an `.xlsx` with no `Holdings` tab
   (`hasHoldingsTab`; its first sheet with rows), comes back as `Parsed`
   `{ kind: "table", rows }`. Matching moves to the main thread, because the saved mappings
   live in `localStorage`, which a worker can't read.
2. **Pure half: `src/domain/import/column-mapping.ts`.** `ColumnMapping` = layout
   (`PresetId | null`), header row, field → column, date format. `firstMapping(rows, saved)`
   tries a **saved mapping first** (any of the top 20 rows whose `headerKey` is saved, and
   whose columns exist there), then `matchPreset` with the preset's fixed format, else a blank
   mapping on the **widest** of the top 20 rows (preamble lines are narrow; earliest on a tie).
   `mappingProblems` names what's missing in words (layout, required columns, two fields on
   one column, the date format); `[]` = ready. `previewRows` = 3 non-blank rows under the
   header, with each date field read in the chosen format (`null` = not that format).
3. **The step is shown only when something is missing.** `withMapping` (in
   `features/import/statement.ts`) passes a ready mapping (saved, or a preset that asks
   nothing) straight through; otherwise `MappingStep` asks. So a bank CSV that matches a
   preset still asks its date format once, and is never asked again on that device.
4. **The step** (`mapping-step.tsx`, preview in `mapping-preview.tsx`): "What is this file?"
   (the preset layouts are the only fields offered), the header row (top 20 non-blank rows),
   one select per field (columns as `A · Header`), the date format when the layout needs one
   (DD/MM only, ADR-0101), the preview, the problems list, and "Use these columns" disabled
   until there are none. The heading takes focus.
5. **Saved per device** (`saved-mappings.ts`): `localStorage` `nwt:import-mappings`, a map of
   `headerKey` → `{ preset, columns, dateFormat? }`. No header text, no row, no file name.
   It is read back through Zod and a 16-hex key check; anything else is dropped. Never synced.
6. **Forgetting:** the pick step says "N column layouts are saved on this device · Forget
   them"; a step opened from a saved mapping offers "Forget these columns".
7. Until #264/#265, a mapped table is refused by name ("Read as “Bank statement”, but
   importing this layout isn't available yet"): they turn `{ rows, mapping }` into rows.

## Consequences

- Mapping is per layout and per device: a second device or member maps it once more.
- The first "Change columns" path for a recognised file belongs to the review in #264/#265.
- Rejected: guessing columns by fuzzy header names (a wrong amount column is worse than a
  question); syncing mappings (needs a record type for no household value); storing the
  header text (the key is enough to recognise it).

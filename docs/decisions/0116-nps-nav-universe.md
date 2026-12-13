# ADR-0116 — NPS scheme NAVs as a whole universe

**Status:** Accepted · 2026-12-13 · issue #297 · builds on [ADR-0064](0064-prices-and-valuation.md), [ADR-0065](0065-price-store-and-route.md), [ADR-0066](0066-price-ingest-schedule.md), [ADR-0113](0113-m7-estimated-values.md) §11

## Context

NPS holdings are valued by hand. ADR-0113 §11 allows an `nps` universe only if one public
file lists every scheme. Fetching one scheme's NAV per request would reveal holdings, so that
is never acceptable.

## Decision

1. **Source:** the NPS Central Recordkeeping Agency (Protean) publishes one zipped CSV a
   day, `https://npscra.proteantech.in/download/NAV_File_DDMMYYYY.zip`, with every scheme of
   every pension fund. It is the same file for everyone, and the URL depends only on the
   date. Its columns are NAV date, PFM id, PFM name, scheme id, scheme name and NAV.
2. **Kind `nps`** joins `UNIVERSE_KINDS`. The existing pipeline then covers it unchanged:
   the twice-daily ingest (ADR-0066), storage (ADR-0065, `kind` is text, so no migration),
   `/api/prices/universe/nps/:date|latest`, and each device's daily download of every kind.
   `fetchNps(date)` unzips the first entry, and the server never sends the file anywhere.
3. **Parser** (`src/domain/prices/nps.ts`, pure): columns are found by header name, else by
   position. Ids are two letters and six digits (`SM001001`), NAVs go through `isPrice`, and
   scheme names land in `names` for the picker (#309). The file's date layout isn't
   documented, so a row counts only if its date reads as the requested day in some common
   layout (DD/MM, MM/DD, ISO, `11-Dec-2026`). A file for another day, or a layout we can't
   read, therefore prices nothing and the ingest fails loudly in the log instead of
   mislabelling NAVs. Bad rows are skipped and counted.
4. **No backfill:** an NPS record is valued at the latest NAV only. The index backfill
   (ADR-0079) exists for the benchmark series, and NPS has no such use yet.
5. **Unverified until the first real run:** the URL and layout come from public reports by
   projects that read this file, because automated page fetches were blocked in the session.
   Tests use a synthetic file. After deploy, the owner checks the `price-ingest` log line for
   `nps` (count around 150 schemes). If the host or layout differs, only `FEED_URLS.nps` and
   the parser change.

## Consequences

- One more file per day for every device (about 5 KB zipped), unrelated to what anyone holds.
- NPS Trust's own NAV report (`npstrust.org.in`) is the fallback source if Protean's file
  moves.
- Rejected: a third-party NAV API (`npsnav.in`), since it adds a dependency on someone else's
  scraper, and per-scheme NAV pages, since a request per scheme reveals holdings.

/**
 * What the parse worker read, and how it becomes review rows on the main thread (#262,
 * ADR-0107). The worker parses only; rows that need the price universes (instrument by
 * ISIN) are built here, so the universes never get copied into the worker. Pure.
 */

import { PRESETS, type PresetId } from "@/domain/import/mapping";
import type { ImportRow } from "@/domain/import/review";
import type { Universes } from "@/domain/prices/universe";
import type { CamsStatement } from "@/parsers/cas/cams";
import type { DepositoryStatement } from "@/parsers/cas/depository-head";
import { camsRows, depositoryRows } from "@/parsers/cas/drafts";
import type { HoldingRow } from "@/parsers/interim/holdings";

export type FileFormat = "xlsx" | "pdf" | "csv";

/** The worker's answer for a file it could read. */
export type Parsed =
  | { kind: "holdings"; rows: HoldingRow[] }
  | { kind: "cams"; statement: CamsStatement }
  | { kind: "depository"; statement: DepositoryStatement }
  /** A CSV: the preset its header matched, or `null` for an unknown layout. */
  | { kind: "csv"; preset: PresetId | null };

/** Where the rows came from: decides the review's "how to fix it" copy. */
export type Source = "spreadsheet" | "statement";

export type Statement =
  | { ok: true; source: Source; rows: ImportRow[] }
  | { ok: false; error: string };

/** The format a file name claims, by extension only; the parser decides what it is. */
export function formatOf(name: string): FileFormat | null {
  const ext = /\.([a-z]+)$/i.exec(name)?.[1]?.toLowerCase();
  return ext === "xlsx" || ext === "pdf" || ext === "csv" ? ext : null;
}

/** Review rows for what was read, or the plain reason it can't be imported (yet). */
export function statementOf(parsed: Parsed, universes: Universes): Statement {
  switch (parsed.kind) {
    case "holdings":
      return { ok: true, source: "spreadsheet", rows: parsed.rows };
    case "cams":
      return {
        ok: true,
        source: "statement",
        rows: camsRows(parsed.statement, universes),
      };
    case "depository":
      return {
        ok: true,
        source: "statement",
        rows: depositoryRows(parsed.statement, universes),
      };
    case "csv":
      return {
        ok: false,
        error: parsed.preset
          ? `Recognised as “${PRESETS[parsed.preset].label}”, but importing this layout isn't available yet.`
          : "The app doesn't recognise this CSV's columns yet.",
      };
  }
}

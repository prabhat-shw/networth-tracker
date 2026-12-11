/**
 * What the parse worker read, and how it becomes review rows on the main thread (#262,
 * ADR-0107). The worker parses only; rows that need the price universes (instrument by
 * ISIN) are built here, so the universes never get copied into the worker. Pure.
 */

import { type BankStatement, readBankStatement } from "@/domain/import/bank";
import {
  type ColumnMapping,
  type FirstMapping,
  firstMapping,
  mappingProblems,
  type SavedMappings,
} from "@/domain/import/column-mapping";
import type { ImportRow } from "@/domain/import/review";
import type { Universes } from "@/domain/prices/universe";
import { holdingsRows } from "@/parsers/broker/holdings";
import { tradebookRows } from "@/parsers/broker/tradebook";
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
  /**
   * A CSV, or a workbook that isn't the interim template: its rows, and once the page has
   * found or asked for them (#263, ADR-0108), the columns to read them by.
   */
  | { kind: "table"; rows: string[][]; mapping?: ColumnMapping };

/** Where the rows came from: decides the review's "how to fix it" copy. */
export type Source = "spreadsheet" | "statement";

export type Statement =
  | { ok: true; source: Source; rows: ImportRow[] }
  /** A bank statement: legs for an account the user picks, not rows to review. */
  | { ok: true; bank: BankStatement }
  | { ok: false; error: string };

/** The format a file name claims, by extension only; the parser decides what it is. */
export function formatOf(name: string): FileFormat | null {
  const ext = /\.([a-z]+)$/i.exec(name)?.[1]?.toLowerCase();
  return ext === "xlsx" || ext === "pdf" || ext === "csv" ? ext : null;
}

/**
 * A table whose columns are known (saved on this device, or a preset with nothing left to
 * ask) gets its mapping; otherwise the mapping step starts from `ask` (#263, ADR-0108).
 */
export function withMapping(
  parsed: Parsed,
  saved: SavedMappings,
): { parsed: Parsed } | { ask: FirstMapping; rows: string[][] } {
  if (parsed.kind !== "table" || parsed.mapping) return { parsed };
  const first = firstMapping(parsed.rows, saved);
  if (mappingProblems(first.mapping).length)
    return { ask: first, rows: parsed.rows };
  return { parsed: { ...parsed, mapping: first.mapping } };
}

/** Review rows for what was read, or the plain reason it can't be imported (yet). */
export function statementOf(
  parsed: Parsed,
  universes: Universes,
  today: string,
): Statement {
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
    case "table": {
      const { mapping, rows } = parsed;
      if (!mapping?.preset || mappingProblems(mapping).length)
        return { ok: false, error: "Choose the file's columns first." };
      if (mapping.preset === "zerodha-tradebook")
        return {
          ok: true,
          source: "statement",
          rows: tradebookRows(rows, mapping, universes),
        };
      if (mapping.preset !== "bank" && mapping.preset !== "bank-signed")
        return {
          ok: true,
          source: "statement",
          rows: holdingsRows(rows, mapping, universes, today),
        };
      // Bank rows become legs on an account the user picks (#265, ADR-0110).
      const bank = readBankStatement(rows, mapping);
      if (!bank.legs.length)
        return {
          ok: false,
          error: bank.problems.length
            ? `None of this statement's transactions could be read (${bank.problems[0].replace(/\.$/, "")}).`
            : "This statement lists no transactions.",
        };
      return { ok: true, bank };
    }
  }
}

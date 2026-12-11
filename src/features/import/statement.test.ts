// Parsed file → review rows (#262, ADR-0107). Synthetic statements only (ADR-0098 §11).
import { describe, expect, it } from "vitest";
import { headerKey as keyOf } from "@/domain/import/mapping";
import { cams, depository, folio, universes } from "@/parsers/cas/cas-fixture";
import { formatOf, statementOf, withMapping } from "./statement";

describe("formatOf", () => {
  it("reads the extension, case-blind, and nothing else", () => {
    expect(formatOf("cas.PDF")).toBe("pdf");
    expect(formatOf("holdings.csv")).toBe("csv");
    expect(formatOf("net-worth.xlsx")).toBe("xlsx");
    expect(formatOf("old.xls")).toBeNull();
    expect(formatOf("pdf")).toBeNull();
    expect(formatOf("statement.pdf.exe")).toBeNull();
  });
});

describe("statementOf", () => {
  it("passes spreadsheet rows through as a spreadsheet", () => {
    const rows = [{ row: 2, status: "skipped" as const, reasons: ["x"] }];
    expect(statementOf({ kind: "holdings", rows }, universes)).toEqual({
      ok: true,
      source: "spreadsheet",
      rows,
    });
  });

  it("builds a CAMS statement's rows with the universes", () => {
    const out = statementOf(
      { kind: "cams", statement: cams([folio()]) },
      universes,
    );
    expect(out.ok && out.source).toBe("statement");
    const row = out.ok ? out.rows[0] : undefined;
    expect(row?.status).toBe("draft");
    expect(row?.status === "draft" && row.draft.fields).toMatchObject({
      instrument: { source: "amfi", code: "900001" },
    });
  });

  it("builds a depository statement's rows", () => {
    const out = statementOf(
      { kind: "depository", statement: depository() },
      universes,
    );
    expect(out.ok && out.source).toBe("statement");
    expect(out.ok && out.rows.length).toBeGreaterThan(0);
  });

  it("refuses a table honestly until its layout imports: unmapped, then by name", () => {
    const rows = [["Instrument", "Qty.", "Avg. cost"]];
    expect(statementOf({ kind: "table", rows }, universes)).toEqual({
      ok: false,
      error: "Choose the file's columns first.",
    });
    const mapping = {
      preset: "zerodha-holdings" as const,
      headerRow: 0,
      columns: { symbol: 0, quantity: 1, averageCost: 2 },
    };
    expect(statementOf({ kind: "table", rows, mapping }, universes)).toEqual({
      ok: false,
      error:
        "Read as “Zerodha holdings”, but importing this layout isn't available yet.",
    });
  });
});

describe("withMapping", () => {
  const bank = [
    ["Date", "Narration", "Debit", "Credit"],
    ["01/04/2026", "Tea", "10", ""],
  ];

  it("asks when a layout isn't settled, and passes everything else through", () => {
    const out = withMapping({ kind: "table", rows: bank }, {});
    expect("ask" in out && out.ask.mapping.preset).toBe("bank");
    const holdings = { kind: "holdings" as const, rows: [] };
    expect(withMapping(holdings, {})).toEqual({ parsed: holdings });
  });

  it("uses a mapping saved for this header without asking", () => {
    const saved = {
      [keyOf(bank[0])]: {
        preset: "bank" as const,
        columns: { date: 0, narration: 1, debit: 2, credit: 3 },
        dateFormat: "DD/MM/YYYY" as const,
      },
    };
    const out = withMapping({ kind: "table", rows: bank }, saved);
    expect("parsed" in out && out.parsed).toMatchObject({
      kind: "table",
      mapping: { preset: "bank", headerRow: 0, dateFormat: "DD/MM/YYYY" },
    });
  });
});

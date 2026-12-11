// Parsed file → review rows (#262, ADR-0107). Synthetic statements only (ADR-0098 §11).
import { describe, expect, it } from "vitest";
import { headerKey as keyOf } from "@/domain/import/mapping";
import { cams, depository, folio, universes } from "@/parsers/cas/cas-fixture";
import { formatOf, statementOf, withMapping } from "./statement";

const TODAY = "2026-12-11";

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
    expect(statementOf({ kind: "holdings", rows }, universes, TODAY)).toEqual({
      ok: true,
      source: "spreadsheet",
      rows,
    });
  });

  it("builds a CAMS statement's rows with the universes", () => {
    const out = statementOf(
      { kind: "cams", statement: cams([folio()]) },
      universes,
      TODAY,
    );
    expect("rows" in out && out.source).toBe("statement");
    const row = "rows" in out ? out.rows[0] : undefined;
    expect(row?.status).toBe("draft");
    expect(row?.status === "draft" && row.draft.fields).toMatchObject({
      instrument: { source: "amfi", code: "900001" },
    });
  });

  it("builds a depository statement's rows", () => {
    const out = statementOf(
      { kind: "depository", statement: depository() },
      universes,
      TODAY,
    );
    expect("rows" in out && out.source).toBe("statement");
    expect("rows" in out && out.rows.length).toBeGreaterThan(0);
  });

  it("reads a mapped broker or bank table, and refuses an unmapped one", () => {
    const rows = [
      ["Instrument", "Qty.", "Avg. cost", "LTP"],
      ["TESTCO", "10", "100.00", "120.00"],
    ];
    expect(statementOf({ kind: "table", rows }, universes, TODAY)).toEqual({
      ok: false,
      error: "Choose the file's columns first.",
    });
    const mapping = {
      preset: "zerodha-holdings" as const,
      headerRow: 0,
      columns: { symbol: 0, quantity: 1, averageCost: 2, lastPrice: 3 },
    };
    const out = statementOf({ kind: "table", rows, mapping }, universes, TODAY);
    expect("rows" in out && out.source).toBe("statement");
    expect("rows" in out && out.rows[0]).toMatchObject({
      row: 2,
      status: "draft",
      draft: { kind: "stock", value: 120000, asOf: TODAY },
    });
    const bank = {
      preset: "bank" as const,
      headerRow: 0,
      columns: { date: 0, narration: 1, debit: 2, credit: 3 },
      dateFormat: "DD/MM/YYYY" as const,
    };
    // A bank layout yields legs for an account the user picks, not review rows.
    const tea = [rows[0], ["01/04/2026", "Tea", "10.00", ""]];
    const read = statementOf(
      { kind: "table", rows: tea, mapping: bank },
      universes,
      TODAY,
    );
    expect("bank" in read && read.bank.legs).toEqual([
      { kind: "out", date: "2026-04-01", amount: 1000, description: "Tea" },
    ]);
    expect(
      statementOf({ kind: "table", rows, mapping: bank }, universes, TODAY),
    ).toEqual({
      ok: false,
      error:
        "None of this statement's transactions could be read (Line 2: the date isn't DD/MM/YYYY).",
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

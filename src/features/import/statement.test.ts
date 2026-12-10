// Parsed file → review rows (#262, ADR-0107). Synthetic statements only (ADR-0098 §11).
import { describe, expect, it } from "vitest";
import { cams, depository, folio, universes } from "@/parsers/cas/cas-fixture";
import { formatOf, statementOf } from "./statement";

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

  it("refuses a CSV honestly: a known layout by name, an unknown one plainly", () => {
    expect(
      statementOf({ kind: "csv", preset: "zerodha-holdings" }, universes),
    ).toEqual({
      ok: false,
      error:
        "Recognised as “Zerodha holdings”, but importing this layout isn't available yet.",
    });
    expect(statementOf({ kind: "csv", preset: null }, universes)).toEqual({
      ok: false,
      error: "The app doesn't recognise this CSV's columns yet.",
    });
  });
});

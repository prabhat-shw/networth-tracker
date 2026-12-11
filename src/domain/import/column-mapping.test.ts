// Column mapping step, pure half (#263, ADR-0108). Synthetic rows only.
import { describe, expect, it } from "vitest";
import {
  asksDateFormat,
  fieldsOf,
  firstMapping,
  guessHeaderRow,
  mappingProblems,
  previewRows,
  toSaved,
  withPreset,
} from "./column-mapping";
import { headerKey } from "./mapping";

const odd = [
  ["Sample Bank Ltd"],
  ["Account", "XXXX1234"],
  [],
  ["When", "What", "Out", "In", "Left"],
  ["01/04/2026", "Opening", "", "", "1,000.00"],
  [],
  ["02/04/2026", "Coffee", "120.00", "", "880.00"],
  ["2026-04-03", "Salary", "", "5,000.00", "5,880.00"],
  ["04/04/2026", "Rent", "2,000.00", "", "3,880.00"],
];

const bank = {
  preset: "bank" as const,
  headerRow: 3,
  columns: { date: 0, narration: 1, debit: 2, credit: 3, balance: 4 },
  dateFormat: "DD/MM/YYYY" as const,
};

/** The saved-mappings map holding `mapping`, as the device would keep it. */
function savedOf(mapping: Parameters<typeof toSaved>[1]) {
  const saved = toSaved(odd, mapping);
  if (!saved) throw new Error("mapping isn't ready");
  return { [saved.key]: saved.saved };
}

describe("fieldsOf / asksDateFormat", () => {
  it("lists a layout's fields with labels, required first by preset order", () => {
    expect(fieldsOf("bank").slice(0, 3)).toEqual([
      { field: "date", label: "Date", required: true, date: true },
      { field: "narration", label: "Narration", required: true, date: false },
      {
        field: "debit",
        label: "Debit (money out)",
        required: true,
        date: false,
      },
    ]);
  });

  it("asks a date format only for dated layouts without a fixed one", () => {
    expect(asksDateFormat("bank")).toBe(true);
    expect(asksDateFormat("zerodha-tradebook")).toBe(false);
    expect(asksDateFormat("zerodha-holdings")).toBe(false);
  });
});

describe("guessHeaderRow", () => {
  it("takes the widest of the top rows, the earliest on a tie", () => {
    expect(guessHeaderRow(odd)).toBe(3);
    expect(
      guessHeaderRow([
        ["a", "b"],
        ["c", "d"],
      ]),
    ).toBe(0);
    expect(guessHeaderRow([])).toBe(0);
  });
});

describe("firstMapping", () => {
  it("starts blank on the widest row for an unknown header", () => {
    expect(firstMapping(odd, {})).toEqual({
      mapping: { preset: null, headerRow: 3, columns: {} },
    });
  });

  it("starts from a matched preset, with its fixed date format", () => {
    const rows = [
      ["symbol", "isin", "trade_date", "trade_type", "quantity", "price"],
    ];
    const { mapping, savedKey } = firstMapping(rows, {});
    expect(savedKey).toBeUndefined();
    expect(mapping).toMatchObject({
      preset: "zerodha-tradebook",
      headerRow: 0,
      dateFormat: "YYYY-MM-DD",
      columns: { symbol: 0, tradeDate: 2, price: 5 },
    });
    expect(mappingProblems(mapping)).toEqual([]);
  });

  it("leaves a bank preset's date format to the user", () => {
    const rows = [["Date", "Narration", "Debit", "Credit", "Balance"]];
    const { mapping } = firstMapping(rows, {});
    expect(mapping.preset).toBe("bank");
    expect(mappingProblems(mapping)).toEqual(["Choose the date format."]);
  });

  it("finds a saved mapping by its header line, before any preset", () => {
    const key = headerKey(odd[3]);
    const moved = [["Another preamble"], ...odd];
    expect(firstMapping(moved, savedOf(bank))).toEqual({
      mapping: { ...bank, headerRow: 4 },
      savedKey: key,
    });
  });

  it("ignores a saved mapping whose columns aren't there", () => {
    const wide = { ...bank, columns: { ...bank.columns, balance: 9 } };
    expect(firstMapping(odd, savedOf(wide)).savedKey).toBeUndefined();
  });
});

describe("mappingProblems", () => {
  it("names what's missing: layout, required columns, shared columns, date format", () => {
    expect(
      mappingProblems({ preset: null, headerRow: 0, columns: {} }),
    ).toEqual(["Choose what this file is."]);
    expect(
      mappingProblems({
        preset: "bank",
        headerRow: 0,
        columns: { date: 0, narration: 1, debit: 2, credit: 2 },
      }),
    ).toEqual([
      "Debit (money out) and Credit (money in) use the same column.",
      "Choose the date format.",
    ]);
    expect(
      mappingProblems({ preset: "bank", headerRow: 0, columns: { date: 0 } }),
    ).toEqual([
      "Choose the narration column.",
      "Choose the debit (money out) column.",
      "Choose the credit (money in) column.",
      "Choose the date format.",
    ]);
    expect(mappingProblems(bank)).toEqual([]);
  });
});

describe("withPreset", () => {
  it("keeps the columns the new layout shares and drops the rest", () => {
    expect(withPreset(bank, "bank-signed")).toEqual({
      preset: "bank-signed",
      headerRow: 3,
      columns: { date: 0, narration: 1, balance: 4 },
      dateFormat: "DD/MM/YYYY",
    });
    expect(withPreset(bank, "zerodha-tradebook").dateFormat).toBe("YYYY-MM-DD");
    expect(withPreset(bank, null).columns).toEqual({});
  });
});

describe("previewRows", () => {
  it("shows three non-blank rows, checking dates in the chosen format", () => {
    const preview = previewRows(odd, bank);
    expect(preview.map((p) => p.row)).toEqual([4, 6, 7]);
    expect(preview[0].cells[0]).toEqual({
      field: "date",
      text: "01/04/2026",
      date: "2026-04-01",
    });
    expect(preview[1].cells[1]).toEqual({ field: "narration", text: "Coffee" });
    expect(preview[2].cells[0]).toEqual({
      field: "date",
      text: "2026-04-03",
      date: null,
    });
  });

  it("is empty until a layout is chosen", () => {
    expect(
      previewRows(odd, { preset: null, headerRow: 3, columns: {} }),
    ).toEqual([]);
  });
});

describe("toSaved", () => {
  it("refuses an unfinished mapping", () => {
    expect(toSaved(odd, { ...bank, dateFormat: undefined })).toBeUndefined();
    expect(toSaved(odd, { ...bank, headerRow: 99 })).toBeUndefined();
  });

  it("keeps the layout, columns and date format, not the header row", () => {
    expect(toSaved(odd, bank)?.saved).toEqual({
      preset: "bank",
      columns: bank.columns,
      dateFormat: "DD/MM/YYYY",
    });
  });
});

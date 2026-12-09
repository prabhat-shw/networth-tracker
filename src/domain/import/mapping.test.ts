import { describe, expect, it } from "vitest";
import {
  HEADER_SCAN_ROWS,
  headerKey,
  matchColumns,
  matchPreset,
  normaliseHeader,
  presetDateFormat,
} from "./mapping";

// Synthetic layouts only (ADR-0098 §11): header names as the exports print them, made-up rows.
const ZERODHA_HOLDINGS = [
  [
    "Instrument",
    "Qty.",
    "Avg. cost",
    "LTP",
    "Cur. val",
    "P&L",
    "Net chg.",
    "Day chg.",
  ],
  ["EXAMPLECO", "10", "100.5", "120", "1200", "195", "19.4", "0.5"],
];
const ZERODHA_CONSOLE = [
  [
    "Symbol",
    "ISIN",
    "Sector",
    "Quantity Available",
    "Average Price",
    "Previous Closing Price",
  ],
];
const TRADEBOOK = [
  [
    "symbol",
    "isin",
    "trade_date",
    "exchange",
    "segment",
    "series",
    "trade_type",
    "auction",
    "quantity",
    "price",
    "trade_id",
    "order_id",
    "order_execution_time",
  ],
];
const GROWW = [
  [
    "Stock Name",
    "ISIN",
    "Quantity",
    "Average buy price",
    "Buy value",
    "Closing price",
    "Closing value",
  ],
];

describe("normaliseHeader", () => {
  it("ignores case, punctuation and spacing", () => {
    expect(normaliseHeader("Withdrawal Amt.")).toBe("withdrawal amt");
    expect(normaliseHeader("  WITHDRAWAL   AMT ")).toBe("withdrawal amt");
    expect(normaliseHeader("withdrawal_amt")).toBe("withdrawal amt");
    expect(normaliseHeader("Balance (INR )")).toBe("balance inr");
    expect(normaliseHeader("Chq./Ref.No.")).toBe("chq ref no");
    expect(normaliseHeader("Ｑty.")).toBe("qty"); // full-width Q via NFKC
  });
});

describe("headerKey", () => {
  it("is stable across spelling noise and trailing blanks", () => {
    const a = headerKey(["Date", "Narration", "Amount"]);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(headerKey([" date ", "NARRATION.", "amount", "", ""])).toBe(a);
  });

  it("differs when the columns differ", () => {
    const a = headerKey(["Date", "Narration", "Amount"]);
    expect(headerKey(["Date", "Amount", "Narration"])).not.toBe(a);
    expect(headerKey(["Date", "Narration"])).not.toBe(a);
    expect(headerKey(["Date Narration", "Amount"])).not.toBe(a);
  });

  it("matches FNV-1a 64 on a known vector", () => {
    expect(headerKey([])).toBe("cbf29ce484222325");
    expect(headerKey(["a"])).toBe("af63dc4c8601ec8c");
  });
});

describe("matchPreset", () => {
  it("recognises Zerodha holdings (Kite and Console)", () => {
    expect(matchPreset(ZERODHA_HOLDINGS)).toEqual({
      preset: "zerodha-holdings",
      headerRow: 0,
      columns: {
        symbol: 0,
        quantity: 1,
        averageCost: 2,
        lastPrice: 3,
        currentValue: 4,
      },
    });
    expect(matchPreset(ZERODHA_CONSOLE)).toEqual({
      preset: "zerodha-holdings",
      headerRow: 0,
      columns: {
        symbol: 0,
        isin: 1,
        quantity: 3,
        averageCost: 4,
        lastPrice: 5,
      },
    });
  });

  it("recognises the Zerodha tradebook, with its ISO dates", () => {
    const m = matchPreset(TRADEBOOK);
    expect(m?.preset).toBe("zerodha-tradebook");
    expect(m?.columns).toEqual({
      symbol: 0,
      isin: 1,
      tradeDate: 2,
      exchange: 3,
      tradeType: 6,
      quantity: 8,
      price: 9,
      tradeId: 10,
      orderId: 11,
    });
    expect(presetDateFormat("zerodha-tradebook")).toBe("YYYY-MM-DD");
    expect(presetDateFormat("bank")).toBeUndefined();
  });

  it("recognises Groww holdings", () => {
    expect(matchPreset(GROWW)).toEqual({
      preset: "groww-holdings",
      headerRow: 0,
      columns: {
        name: 0,
        isin: 1,
        quantity: 2,
        averageCost: 3,
        closingPrice: 5,
        currentValue: 6,
      },
    });
  });

  it("finds a bank header below preamble lines", () => {
    const rows = [
      ["Account statement", "", "", "", "", "", ""],
      ["Account No", "XXXX0000", "", "", "", "", ""],
      ["", "", "", "", "", "", ""],
      [
        "Date",
        "Narration",
        "Chq./Ref.No.",
        "Value Dt",
        "Withdrawal Amt.",
        "Deposit Amt.",
        "Closing Balance",
      ],
      ["01/04/26", "SYNTHETIC UPI", "0001", "01/04/26", "100.00", "", "900.00"],
    ];
    expect(matchPreset(rows)).toEqual({
      preset: "bank",
      headerRow: 3,
      columns: {
        date: 0,
        narration: 1,
        debit: 4,
        credit: 5,
        balance: 6,
        valueDate: 3,
        reference: 2,
      },
    });
  });

  it.each([
    [
      [
        "Transaction Date",
        "Value Date",
        "Transaction Remarks",
        "Withdrawal Amount (INR )",
        "Deposit Amount (INR )",
        "Balance (INR )",
      ],
    ],
    [["Txn Date", "Description", "Ref No.", "Debit", "Credit", "Balance"]],
    [["Date", "Particulars", "Dr", "Cr", "Balance"]],
    [["Posting Date", "Remarks", "Withdrawals", "Deposits"]],
  ])("matches bank aliases: %j", (header) => {
    const m = matchPreset([header]);
    expect(m?.preset).toBe("bank");
    if (m?.preset !== "bank") return;
    expect(header[m.columns.date ?? -1]).toMatch(/date/i);
    expect(m.columns.narration).toBeDefined();
    expect(m.columns.debit).toBeDefined();
    expect(m.columns.credit).toBeDefined();
  });

  it("does not take a value date as the transaction date", () => {
    const m = matchPreset([
      ["Value Date", "Transaction Date", "Particulars", "Debit", "Credit"],
    ]);
    expect(m?.columns).toMatchObject({ date: 1, valueDate: 0 });
  });

  it("recognises a single signed amount with a Dr/Cr column", () => {
    expect(
      matchPreset([["Date", "Description", "Amount", "Dr/Cr", "Balance"]]),
    ).toEqual({
      preset: "bank-signed",
      headerRow: 0,
      columns: { date: 0, narration: 1, amount: 2, drCr: 3, balance: 4 },
    });
    expect(
      matchPreset([["Txn Date", "Narration", "Amount (INR)"]])?.preset,
    ).toBe("bank-signed");
  });

  it("returns undefined for an unknown layout or a header too far down", () => {
    expect(
      matchPreset([
        ["Foo", "Bar"],
        ["1", "2"],
      ]),
    ).toBeUndefined();
    expect(matchPreset([])).toBeUndefined();
    const deep = Array.from({ length: HEADER_SCAN_ROWS }, () => ["preamble"]);
    expect(matchPreset([...deep, ...GROWW])).toBeUndefined();
    expect(matchPreset([...deep.slice(1), ...GROWW])?.headerRow).toBe(
      HEADER_SCAN_ROWS - 1,
    );
  });

  it("needs every required column and never maps one column twice", () => {
    expect(
      matchColumns(["Date", "Narration", "Debit"], "bank"),
    ).toBeUndefined();
    expect(
      matchColumns(["Instrument", "Qty.", "Avg. cost"], "zerodha-holdings"),
    ).toEqual({
      symbol: 0,
      quantity: 1,
      averageCost: 2,
    });
    expect(
      matchColumns(["Date", "Narration", "Debit", "Debit"], "bank"),
    ).toBeUndefined();
  });
});

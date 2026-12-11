// Broker exports → import rows (#264, ADR-0109). Synthetic only: every symbol and ISIN is
// invented (ADR-0098 §11); TESTCO's ISIN is SHARE, the fund's is ISIN_A in the fixture.
import { describe, expect, it } from "vitest";
import type { ColumnMapping } from "@/domain/import/column-mapping";
import { existingOf } from "@/domain/import/dedupe";
import {
  type ImportRow,
  legWritesOf,
  NO_CHOICES,
  review,
  writesOf,
} from "@/domain/import/review";
import { type StoredRecord, typeRecords } from "@/domain/records/typed";
import { ISIN_A, SHARE, universes } from "../cas/cas-fixture";
import { holdingsRows } from "./holdings";
import { tradebookRows } from "./tradebook";

const TODAY = "2026-12-11";
const draftOf = (row: ImportRow) => {
  if (row.status !== "draft") throw new Error(`row ${row.row}: ${row.status}`);
  return row.draft;
};

describe("holdingsRows", () => {
  const kite: ColumnMapping = {
    preset: "zerodha-holdings",
    headerRow: 0,
    columns: { symbol: 0, isin: 1, quantity: 2, averageCost: 3, lastPrice: 4 },
  };
  const rows = [
    ["Instrument", "ISIN", "Qty.", "Avg. cost", "LTP"],
    ["TESTCO", SHARE, "1,000", "100.50", "120.25"],
    ["NEWCO", "", "5", "10", "11.5"],
    ["FUNDETF", ISIN_A, "2.5", "10", "13.5"],
    [],
    ["GONE", "", "0", "10", "12"],
    ["BAD", "", "ten", "10", "12"],
    ["NOPRICE", "", "3", "10", ""],
  ];

  it("makes a stock per row, found by ISIN, else by symbol, a fund by its INF ISIN", () => {
    const out = holdingsRows(rows, kite, universes, TODAY);
    expect(out.map((r) => [r.row, r.status])).toEqual([
      [2, "draft"],
      [3, "draft"],
      [4, "draft"],
      [6, "skipped"],
      [7, "unmapped"],
      [8, "unmapped"],
    ]);
    expect(draftOf(out[0])).toMatchObject({
      kind: "stock",
      name: "TESTCO",
      value: 12025000,
      asOf: TODAY,
      owners: [{ name: "Me", shareBps: 10000 }],
      fields: {
        quantity: "1000",
        instrument: { source: "nse", code: "TESTCO" },
      },
    });
    expect(draftOf(out[1]).fields.instrument).toEqual({
      source: "nse",
      code: "NEWCO",
    });
    expect(draftOf(out[2])).toMatchObject({
      kind: "mutualFund",
      value: 3375,
      fields: {
        quantity: "2.5",
        instrument: { source: "amfi", code: "900001" },
        plan: "regular",
      },
      defaulted: ["plan"],
    });
    expect(out[4]).toMatchObject({ reasons: ["The quantity is unreadable."] });
  });

  it("takes Groww's name, ISIN and closing value", () => {
    const groww: ColumnMapping = {
      preset: "groww-holdings",
      headerRow: 1,
      columns: {
        name: 0,
        isin: 1,
        quantity: 2,
        averageCost: 3,
        currentValue: 4,
      },
    };
    const out = holdingsRows(
      [
        ["Holdings statement"],
        [
          "Stock Name",
          "ISIN",
          "Quantity",
          "Average buy price",
          "Closing value",
        ],
        ["Test Company Ltd", SHARE, "4", "90", "₹ 1,02,400.00"],
        ["Unlisted Co", "INE999Z01019", "1", "5", "6"],
      ],
      groww,
      universes,
      TODAY,
    );
    expect(draftOf(out[0])).toMatchObject({
      name: "Test Company Ltd",
      value: 10240000,
      fields: { instrument: { source: "nse", code: "TESTCO" } },
    });
    // No universe lists it and there is no symbol: the ISIN is its code (ADR-0106).
    expect(draftOf(out[1]).fields.instrument).toEqual({
      source: "nse",
      code: "INE999Z01019",
    });
  });
});

describe("tradebookRows", () => {
  const tb: ColumnMapping = {
    preset: "zerodha-tradebook",
    headerRow: 0,
    columns: {
      symbol: 0,
      isin: 1,
      tradeDate: 2,
      tradeType: 3,
      quantity: 4,
      price: 5,
    },
    dateFormat: "YYYY-MM-DD",
  };
  const header = [
    "symbol",
    "isin",
    "trade_date",
    "trade_type",
    "quantity",
    "price",
  ];
  // Hand FIFO: buy 10 @100, buy 5 @120, sell 12 @130 → 3 left from the second lot, cost 360.
  const trades = [
    header,
    ["TESTCO", SHARE, "2025-01-10", "buy", "10", "100"],
    ["NEWCO", "", "2025-02-01", "buy", "4", "50"],
    ["TESTCO", SHARE, "2025-03-10", "BUY", "5", "120"],
    ["TESTCO", SHARE, "2025-06-10", "sell", "12", "130"],
    ["NEWCO", "", "2025-03-01", "sell", "4", "55"],
  ];

  it("replays each instrument FIFO into lots and legs, to the paisa", () => {
    const out = tradebookRows(trades, tb, universes);
    expect(out.map((r) => [r.row, r.status])).toEqual([
      [2, "draft"],
      [3, "skipped"],
    ]);
    const d = draftOf(out[0]);
    expect(d).toMatchObject({
      kind: "stock",
      name: "TESTCO",
      asOf: "2025-06-10",
      value: 39000,
      fields: {
        quantity: "3",
        instrument: { source: "nse", code: "TESTCO" },
        lots: [{ quantity: "3", cost: 36000, acquired: "2025-03-10" }],
      },
    });
    expect(d.history?.reconciled).toBe(true);
    expect(d.history?.legs).toEqual([
      {
        kind: "in",
        date: "2025-01-10",
        amount: 100000,
        description: "Bought 10 at ₹100",
      },
      {
        kind: "in",
        date: "2025-03-10",
        amount: 60000,
        description: "Bought 5 at ₹120",
      },
      {
        kind: "out",
        date: "2025-06-10",
        amount: 156000,
        description: "Sold 12 at ₹130",
      },
    ]);
  });

  it("refuses an instrument with an unreadable trade, and keeps legs when lots fail", () => {
    const out = tradebookRows(
      [
        header,
        ["TESTCO", SHARE, "10/01/2025", "buy", "10", "100"],
        ["OLDCO", "", "2025-01-10", "sell", "5", "20"],
        ["OLDCO", "", "2025-02-10", "buy", "8", "10"],
      ],
      tb,
      universes,
    );
    expect(out[0]).toEqual({
      row: 2,
      status: "unmapped",
      reasons: ["Line 2 has an unreadable date."],
    });
    const old = draftOf(out[1]);
    expect(old.fields.quantity).toBe("3");
    expect(old.fields.lots).toBeUndefined();
    expect(old.history?.reconciled).toBe(false);
    expect(old.history?.legs).toHaveLength(2);
  });

  it("imports once; the same tradebook again adds no record or leg", () => {
    const ME = "0a000000-0000-4000-8000-000000000001";
    const household = {
      me: ME,
      members: [{ memberId: ME, name: "T" }],
      goals: [],
    };
    const store: StoredRecord[] = [];
    let n = 0;
    const stored = (type: string, data: unknown): StoredRecord => ({
      id: `0c000000-0000-4000-8000-${(++n).toString(16).padStart(12, "0")}`,
      type: type as StoredRecord["type"],
      schemaVersion: 1,
      data,
      modifiedAt: "2026-12-11T00:00:00Z",
      modifiedBy: ME,
    });
    const run = () =>
      review(
        tradebookRows(trades, tb, universes),
        household,
        existingOf(typeRecords(store)),
        NO_CHOICES,
      );

    const first = run();
    const writes = writesOf(first);
    expect(writes).toHaveLength(1);
    const rec = stored(writes[0].type, writes[0].data);
    store.push(rec);
    for (const lw of legWritesOf(first))
      for (const leg of lw.legs)
        store.push(stored("transaction", { ...leg, accountId: rec.id }));
    expect(store).toHaveLength(4);

    const again = run();
    expect(writesOf(again)).toEqual([]);
    expect(legWritesOf(again).flatMap((w) => w.legs)).toEqual([]);
  });
});

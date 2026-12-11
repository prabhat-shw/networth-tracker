// Bank statement rows → legs (#265, ADR-0110). Synthetic rows only (ADR-0098 §11).
import { describe, expect, it } from "vitest";
import { planBank, readBankStatement } from "./bank";
import type { ColumnMapping } from "./column-mapping";

const split: ColumnMapping = {
  preset: "bank",
  headerRow: 1,
  columns: { date: 0, narration: 1, debit: 2, credit: 3, balance: 4 },
  dateFormat: "DD/MM/YYYY",
};

const rows = [
  ["Sample Bank statement"],
  ["Date", "Narration", "Debit", "Credit", "Balance"],
  ["01/04/2026", "Opening balance", "", "", "1,000.00"],
  ["02/04/2026", "UPI   coffee shop", "120.00", "", "880.00"],
  ["02/04/2026", "UPI coffee shop", "120.00", "", "760.00"],
  [],
  ["03/04/2026", "Salary", "", "50,000.00", "50,760.00"],
  ["31/02/2026", "Bad date", "1.00", "", "1.00"],
  ["04/04/2026", "Junk", "abc", "", "1.00"],
  ["05/04/2026", "Both", "1.00", "2.00", "1.00"],
];

describe("readBankStatement", () => {
  it("makes a leg per debit or credit, and reports unreadable lines by number", () => {
    const s = readBankStatement(rows, split);
    expect(s.legs).toEqual([
      {
        kind: "out",
        date: "2026-04-02",
        amount: 12000,
        description: "UPI coffee shop",
      },
      {
        kind: "out",
        date: "2026-04-02",
        amount: 12000,
        description: "UPI coffee shop",
      },
      {
        kind: "in",
        date: "2026-04-03",
        amount: 5000000,
        description: "Salary",
      },
    ]);
    expect(s.empty).toBe(1);
    expect(s.problems).toEqual([
      "Line 8: the date isn't DD/MM/YYYY.",
      "Line 9: unreadable debit.",
      "Line 10: unreadable row (both debit and credit).",
    ]);
    expect(s.closing).toEqual({ value: 5076000, asOf: "2026-04-03" });
  });

  it("reads one signed amount column, with or without a Dr/Cr flag", () => {
    const signed: ColumnMapping = {
      preset: "bank-signed",
      headerRow: 0,
      columns: { date: 0, narration: 1, amount: 2, drCr: 3 },
      dateFormat: "YYYY-MM-DD",
    };
    const s = readBankStatement(
      [
        ["Date", "Narration", "Amount", "Dr/Cr"],
        ["2026-04-01", "Rent", "15000", "DR"],
        ["2026-04-02", "Refund", "250.50", "Cr"],
        ["2026-04-03", "Fee", "-10", ""],
        ["2026-04-04", "Odd", "5", "X"],
      ],
      signed,
    );
    expect(s.legs.map((l) => [l.kind, l.amount])).toEqual([
      ["out", 1500000],
      ["in", 25050],
      ["out", 1000],
    ]);
    expect(s.problems).toEqual(["Line 5: unreadable debit or credit."]);
    expect(s.closing).toBeUndefined();
  });

  it("takes the closing balance from the latest day, whichever way the file runs", () => {
    const newestFirst = [rows[1], rows[6], rows[4], rows[3], rows[2]];
    expect(
      readBankStatement(newestFirst, { ...split, headerRow: 0 }).closing,
    ).toEqual({
      value: 5076000,
      asOf: "2026-04-03",
    });
    const sameDay = [rows[1], rows[3], rows[4]];
    expect(
      readBankStatement(sameDay, { ...split, headerRow: 0 }).closing,
    ).toEqual({
      value: 76000,
      asOf: "2026-04-02",
    });
  });

  it("cuts a long narration to 120 characters", () => {
    const long = [rows[1], ["03/04/2026", "x".repeat(300), "1", "", ""]];
    const [leg] = readBankStatement(long, { ...split, headerRow: 0 }).legs;
    expect(leg.description).toHaveLength(120);
  });
});

describe("planBank", () => {
  const statement = readBankStatement(rows, split);
  const account = { id: "acct", value: 100000, asOf: "2026-03-31", legs: [] };

  it("adds every leg and moves the value to a newer closing balance", () => {
    expect(planBank(statement, account)).toEqual({
      add: statement.legs,
      have: 0,
      balance: { value: 5076000, asOf: "2026-04-03" },
    });
  });

  it("adds only missing legs (one of two equal ones), and nothing the second time", () => {
    const one = { ...statement.legs[0], accountId: "acct" };
    const plan = planBank(statement, { ...account, legs: [one] });
    expect(plan.add).toEqual(statement.legs.slice(1));
    expect(plan.have).toBe(1);
    const all = planBank(statement, {
      id: "acct",
      value: 5076000,
      asOf: "2026-04-03",
      legs: statement.legs,
    });
    expect(all).toEqual({ add: [], have: 3 });
  });

  it("leaves a newer value alone, and says why", () => {
    const plan = planBank(statement, { ...account, asOf: "2026-05-01" });
    expect(plan.balance).toBeUndefined();
    expect(plan.balanceNote).toMatch(/newer/);
  });
});

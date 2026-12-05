import { describe, expect, it } from "vitest";
import { cagr, xirr, yearsBetween } from "./xirr";

describe("xirr", () => {
  it("matches the spreadsheet XIRR() reference example (0.373362535)", () => {
    // Microsoft's documented XIRR example; the spreadsheet returns 37.34%.
    const r = xirr([
      { date: "2008-01-01", amount: -10_000 },
      { date: "2008-03-01", amount: 2_750 },
      { date: "2008-10-30", amount: 4_250 },
      { date: "2009-02-15", amount: 3_250 },
      { date: "2009-04-01", amount: 2_750 },
    ]);
    expect(r).toBeCloseTo(0.373362535, 8);
  });

  it("solves a negative return", () => {
    // 2020 is a leap year: 366 days, so the spreadsheet uses 366/365 years.
    const r = xirr([
      { date: "2020-01-01", amount: -1_000_00 },
      { date: "2021-01-01", amount: 900_00 },
    ]);
    expect(r).toBeCloseTo(0.9 ** (365 / 366) - 1, 10);
  });

  it("solves a SIP: twelve monthly ₹10,000 then ₹1,30,000", () => {
    const flows = Array.from({ length: 12 }, (_, m) => ({
      date: `2025-${String(m + 1).padStart(2, "0")}-01`,
      amount: -10_000_00,
    }));
    const r = xirr([...flows, { date: "2026-01-01", amount: 1_30_000_00 }]);
    // Cross-checked by an independent Newton's-method solve of the same NPV equation.
    expect(r).toBeCloseTo(0.156698351, 8);
  });

  it("has no solution with one flow, flows on one side, or one day", () => {
    expect(xirr([{ date: "2026-01-01", amount: -1 }])).toBeNull();
    expect(xirr([])).toBeNull();
    expect(
      xirr([
        { date: "2026-01-01", amount: -1_000 },
        { date: "2026-06-01", amount: -1_000 },
      ]),
    ).toBeNull();
    expect(
      xirr([
        { date: "2026-01-01", amount: -1_000 },
        { date: "2026-01-01", amount: 1_100 },
      ]),
    ).toBeNull();
  });

  it("returns −100%-ish rather than NaN when almost everything is lost", () => {
    const r = xirr([
      { date: "2025-01-01", amount: -1_000_00 },
      { date: "2026-01-01", amount: 1 },
    ]);
    expect(r).not.toBeNull();
    expect(r as number).toBeLessThan(-0.99);
  });
});

describe("cagr", () => {
  it("is the compound annual rate", () => {
    expect(cagr(100_00, 121_00, 2)).toBeCloseTo(0.1, 12);
    expect(cagr(100_00, 81_00, 2)).toBeCloseTo(-0.1, 12);
  });

  it("is null without positive values or elapsed time", () => {
    expect(cagr(0, 100, 1)).toBeNull();
    expect(cagr(100, -5, 1)).toBeNull();
    expect(cagr(100, 200, 0)).toBeNull();
  });

  it("counts years on a 365-day basis", () => {
    expect(yearsBetween("2025-01-01", "2026-01-01")).toBe(1);
  });
});

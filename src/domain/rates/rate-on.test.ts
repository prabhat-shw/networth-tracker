import { describe, expect, it } from "vitest";
import { periodOf, rateOn } from "./rate-on";
import { RATES, type RateKind } from "./table";

describe("periodOf", () => {
  it("finds the Indian quarter, month ends included", () => {
    expect(periodOf("quarter", "2026-04-01")).toEqual({
      start: "2026-04-01",
      end: "2026-06-30",
    });
    expect(periodOf("quarter", "2026-09-30")).toEqual({
      start: "2026-07-01",
      end: "2026-09-30",
    });
    expect(periodOf("quarter", "2026-12-31")).toEqual({
      start: "2026-10-01",
      end: "2026-12-31",
    });
    expect(periodOf("quarter", "2024-02-29")).toEqual({
      start: "2024-01-01",
      end: "2024-03-31",
    });
  });

  it("finds the financial year on either side of 1 April", () => {
    expect(periodOf("fy", "2026-03-31")).toEqual({
      start: "2025-04-01",
      end: "2026-03-31",
    });
    expect(periodOf("fy", "2026-04-01")).toEqual({
      start: "2026-04-01",
      end: "2027-03-31",
    });
  });
});

describe("rateOn", () => {
  it("changes rate exactly at a period edge", () => {
    expect(rateOn("scss", "2023-03-31")?.bps).toBe(800);
    expect(rateOn("scss", "2023-04-01")?.bps).toBe(820);
    expect(rateOn("ssy", "2023-12-31")?.bps).toBe(800);
    expect(rateOn("ssy", "2024-01-01")?.bps).toBe(820);
    expect(rateOn("epf", "2022-03-31")?.bps).toBe(810);
    expect(rateOn("epf", "2022-04-01")?.bps).toBe(815);
  });

  it("returns the period with the rate", () => {
    expect(rateOn("ppf", "2025-08-15")).toEqual({
      bps: 710,
      period: { start: "2025-07-01", end: "2025-09-30" },
      carried: false,
    });
  });

  it("carries the last rate past the declared end, flagged", () => {
    expect(rateOn("ppf", "2026-12-31")?.carried).toBe(false);
    expect(rateOn("ppf", "2027-01-01")).toEqual({
      bps: 710,
      period: { start: "2027-01-01", end: "2027-03-31" },
      carried: true,
    });
    expect(rateOn("epf", "2026-03-31")?.carried).toBe(false);
    expect(rateOn("epf", "2026-04-01")).toMatchObject({
      bps: 825,
      carried: true,
    });
  });

  it("has no rate before the table starts", () => {
    expect(rateOn("ppf", "2020-03-31")).toBeNull();
    expect(rateOn("epf", "2008-03-31")).toBeNull();
  });

  it("refuses a kind without declared rates", () => {
    expect(() => rateOn("fixedDeposit", "2026-01-01")).toThrow(RangeError);
    expect(() => rateOn("toString", "2026-01-01")).toThrow(RangeError);
  });

  it("reads a table passed in, for a new row", () => {
    const table = {
      ...RATES,
      ppf: {
        period: "quarter" as const,
        rows: [...RATES.ppf.rows, { from: "2027-01-01", bps: 700 }],
        through: "2027-03-31",
      },
    };
    expect(rateOn("ppf", "2027-02-01", table)).toMatchObject({
      bps: 700,
      carried: false,
    });
  });
});

describe("RATES", () => {
  const kinds = Object.keys(RATES) as RateKind[];

  it.each(kinds)("%s: rows start on period starts, oldest first", (kind) => {
    const { period, rows, through } = RATES[kind];
    expect(rows.length).toBeGreaterThan(0);
    for (const [i, row] of rows.entries()) {
      expect(periodOf(period, row.from).start).toBe(row.from);
      expect(Number.isInteger(row.bps)).toBe(true);
      expect(row.bps).toBeGreaterThan(0);
      expect(row.bps).toBeLessThan(2_000);
      if (i > 0) expect(row.from > rows[i - 1].from).toBe(true);
      if (i > 0) expect(row.bps).not.toBe(rows[i - 1].bps);
    }
    expect(periodOf(period, through).end).toBe(through);
    expect(through >= rows[rows.length - 1].from).toBe(true);
  });
});

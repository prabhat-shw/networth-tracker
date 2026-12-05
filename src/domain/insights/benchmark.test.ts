import { describe, expect, it } from "vitest";
import {
  type BenchmarkSeries,
  benchmarkReturn,
  benchmarkSeries,
  closeOn,
} from "./benchmark";
import { xirr } from "./xirr";

const LAKH = 1_00_000_00;
const points: BenchmarkSeries["points"] = [
  ["2025-01-01", "100"],
  ["2025-07-02", "105"],
  ["2025-07-03", "104.5"],
  ["2026-01-01", "110"],
];

describe("benchmarkSeries", () => {
  it("accepts dated levels and refuses anything else", () => {
    expect(benchmarkSeries.parse({ code: "NIFTY 50", points })).toBeTruthy();
    expect(
      benchmarkSeries.safeParse({ code: "NIFTY 50", points: [["x", "1"]] })
        .success,
    ).toBe(false);
    expect(
      benchmarkSeries.safeParse({
        code: "NIFTY 50",
        points: [["2025-01-01", "1e3"]],
      }).success,
    ).toBe(false);
  });
});

describe("closeOn", () => {
  it("takes the last close on or before the date", () => {
    expect(closeOn(points, "2025-07-02")).toBe(105);
    // A weekend or holiday uses the previous close.
    expect(closeOn(points, "2025-07-05")).toBe(104.5);
  });

  it("knows nothing before the series or across a hole", () => {
    expect(closeOn(points, "2024-12-31")).toBeUndefined();
    expect(closeOn(points, "2025-10-01")).toBeUndefined();
    expect(closeOn([], "2025-10-01")).toBeUndefined();
  });
});

describe("benchmarkReturn", () => {
  it("is the index's own return for a lump sum held a year", () => {
    const r = benchmarkReturn(
      { date: "2025-01-01", value: 10 * LAKH },
      [],
      "2026-01-01",
      points,
    );
    expect(r).toBeCloseTo(0.1, 8);
  });

  it("puts each flow in on its own date, at that day's close", () => {
    // ₹10 L at 100, ₹5 L more at 105, ₹1 L out at 104.5; all valued at 110.
    const flows = [
      { date: "2025-07-02", amount: -5 * LAKH },
      { date: "2025-07-03", amount: 1 * LAKH },
    ];
    const terminal = Math.round(
      (10 * LAKH * 110) / 100 +
        (5 * LAKH * 110) / 105 -
        (1 * LAKH * 110) / 104.5,
    );
    const r = benchmarkReturn(
      { date: "2025-01-01", value: 10 * LAKH },
      flows,
      "2026-01-01",
      points,
    );
    // A portfolio that ended exactly there earned exactly the benchmark's rate.
    expect(r).toBe(
      xirr([
        { date: "2025-01-01", amount: -10 * LAKH },
        ...flows,
        { date: "2026-01-01", amount: terminal },
      ]),
    );
    expect(r).not.toBeNull();
    expect(r ?? 0).toBeGreaterThan(0.08);
  });

  it("has no answer when the history doesn't cover every date", () => {
    const open = { date: "2025-01-01", value: 10 * LAKH };
    expect(benchmarkReturn(open, [], "2026-01-01", points.slice(1))).toBeNull();
    expect(
      benchmarkReturn(
        open,
        [{ date: "2025-10-01", amount: -LAKH }],
        "2026-01-01",
        points,
      ),
    ).toBeNull();
    expect(benchmarkReturn(open, [], "2026-03-01", points)).toBeNull();
  });
});

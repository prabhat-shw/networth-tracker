import { describe, expect, it } from "vitest";
import type { SnapshotData } from "../records/snapshot";
import { hygiene, MAX_HYGIENE, monthChange } from "./changes";
import type { Holding } from "./shape";

const LAKH = 1_00_000_00;
const point = (
  date: string,
  buckets: SnapshotData["buckets"],
  liabilities = 0,
): SnapshotData => {
  const assets = Object.values(buckets).reduce((t, v) => t + (v ?? 0), 0);
  const totals = { assets, liabilities, net: assets - liabilities };
  return {
    date,
    household: totals,
    members: {},
    formerMembers: { assets: 0, liabilities: 0, net: 0 },
    buckets,
    stale: false,
  };
};

describe("monthChange", () => {
  const series = [
    point("2026-10-01", { cashBank: 1 * LAKH }),
    point(
      "2026-11-03",
      { cashBank: 5 * LAKH, investments: 10 * LAKH },
      20 * LAKH,
    ),
    point("2026-11-20", { cashBank: 9 * LAKH }),
    point(
      "2026-12-05",
      { cashBank: 4 * LAKH, investments: 12 * LAKH, property: 1 * LAKH },
      18 * LAKH,
    ),
  ];

  it("diffs against the last point a month back, largest move first", () => {
    const c = monthChange(series, "2026-12-05");
    expect(c).toEqual({
      status: "ok",
      since: "2026-11-03",
      lines: [
        { line: "cashBank", amount: -1 * LAKH },
        { line: "investments", amount: 2 * LAKH },
        { line: "liabilities", amount: 2 * LAKH },
        { line: "property", amount: 1 * LAKH },
      ].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)),
      net: 4 * LAKH,
    });
    if (c.status === "ok")
      expect(c.lines.reduce((t, l) => t + l.amount, 0)).toBe(c.net);
  });

  it("waits until a point is a month old", () => {
    expect(monthChange(series.slice(2), "2026-12-05")).toEqual({
      status: "tooEarly",
      readyOn: "2026-12-20",
    });
    expect(monthChange([], "2026-12-05")).toEqual({
      status: "tooEarly",
      readyOn: null,
    });
  });
});

describe("hygiene", () => {
  let n = 0;
  const h = (over: Partial<Holding> & Pick<Holding, "value">): Holding => ({
    id: `h${++n}`,
    name: `h${n}`,
    kind: "bankAccount",
    asOf: "2026-12-01",
    earmarked: 0,
    ...over,
  });
  const today = "2026-12-05";

  it("ranks by age × share, not age alone, and tells the kinds apart", () => {
    const flat = h({
      name: "Flat",
      kind: "realEstate",
      value: 70 * LAKH,
      asOf: "2026-07-05",
    });
    const gold = h({
      name: "Gold",
      kind: "preciousMetal",
      value: 2 * LAKH,
      asOf: "2025-01-01",
      price: { asOf: "2026-12-03", stale: true },
    });
    const wallet = h({
      name: "Wallet",
      kind: "wallet",
      value: 1 * LAKH,
      asOf: "2026-01-01",
    });
    const fresh = h({
      name: "Fund",
      kind: "mutualFund",
      value: 27 * LAKH,
      price: { asOf: "2026-12-04", stale: false },
    });
    const out = hygiene([wallet, gold, fresh, flat], today);
    expect(out.items.map((i) => [i.name, i.kind, i.days, i.bps])).toEqual([
      ["Flat", "manual", 153, 7_000],
      ["Wallet", "manual", 338, 100],
      ["Gold", "feed", 2, 200],
    ]);
    expect(out.more).toBe(0);
  });

  it("skips recent manual values and zero values", () => {
    const out = hygiene(
      [
        h({ value: LAKH, asOf: "2026-11-10" }),
        h({ value: 0, asOf: "2020-01-01" }),
      ],
      today,
    );
    expect(out).toEqual({ items: [], more: 0 });
  });

  it("caps the list and counts the rest", () => {
    const old = Array.from({ length: 7 }, () =>
      h({ value: LAKH, asOf: "2026-01-01" }),
    );
    const out = hygiene(old, today);
    expect(out.items).toHaveLength(MAX_HYGIENE);
    expect(out.more).toBe(2);
  });
});

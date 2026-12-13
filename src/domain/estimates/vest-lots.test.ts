import { describe, expect, it } from "vitest";
import type { Universe } from "../prices/universe";
import { type AssetData, assetData } from "../records/asset";
import { sumUnits, toUnits } from "../units";
import {
  latestUnitPrice,
  lotCost,
  pendingTranches,
  recordVests,
  tranches,
} from "./vest-lots";
import type { Grant } from "./vesting";

// 120 units over 4 years, quarterly, after a 1-year cliff: 16 tranches of 7.5.
const FOUR_YEARS: Grant = {
  granted: "120",
  vestingStart: "2025-01-15",
  schedule: "quarterly",
  vestMonths: 48,
  cliffMonths: 12,
};

type Rsu = Extract<AssetData, { kind: "rsu" }>;
const rsu = (extra: object = {}): Rsu =>
  assetData.parse({
    owners: [
      { memberId: "0a000000-0000-4000-8000-0000000000a1", shareBps: 10_000 },
    ],
    includeInNetWorth: true,
    tags: [],
    allocations: [],
    asOf: "2025-01-15",
    name: "Grant",
    value: 0,
    kind: "rsu",
    plan: "rsu",
    quantity: "0",
    unvested: "120",
    instrument: { source: "us", code: "GOOG" },
    vestingStart: "2025-01-15",
    schedule: "quarterly",
    granted: "120",
    vestMonths: 48,
    cliffMonths: 12,
    ...extra,
  }) as Rsu;

describe("tranches", () => {
  it("merges the tranches due by the cliff into one vest on the cliff", () => {
    const all = tranches(FOUR_YEARS);
    expect(all).toHaveLength(13);
    expect(all[0]).toEqual({ date: "2026-01-15", quantity: "30" });
    expect(all[1]).toEqual({ date: "2026-04-15", quantity: "7.5" });
    expect(all.at(-1)).toEqual({ date: "2029-01-15", quantity: "7.5" });
    expect(sumUnits(all)).toBe(toUnits("120"));
  });

  it("puts the rounding on the tranches so they add up to the grant", () => {
    const g: Grant = {
      granted: "100",
      vestingStart: "2025-01-31",
      schedule: "monthly",
      vestMonths: 12,
    };
    const all = tranches(g);
    expect(all).toHaveLength(12);
    expect(all[0]).toEqual({ date: "2025-02-28", quantity: "8.33333333" });
    expect(sumUnits(all)).toBe(toUnits("100"));
  });
});

describe("pendingTranches", () => {
  it("offers one tranche per vest date up to today", () => {
    expect(pendingTranches(rsu(), "2026-01-14")).toEqual([]);
    expect(pendingTranches(rsu(), "2026-04-15")).toEqual([
      { date: "2026-01-15", quantity: "30" },
      { date: "2026-04-15", quantity: "7.5" },
    ]);
  });

  it("offers nothing without a grant", () => {
    const plain = rsu({ granted: undefined, vestMonths: undefined });
    expect(pendingTranches(plain, "2030-01-01")).toEqual([]);
  });

  it("re-recording adds nothing", () => {
    const today = "2026-07-20";
    const vests = pendingTranches(rsu(), today).map((t) => ({
      ...t,
      perUnit: 150_00,
    }));
    const once = recordVests(rsu(), vests);
    expect(pendingTranches(once, today)).toEqual([]);
    expect(recordVests(once, [])).toBe(once);
  });

  it("offers the rest of a tranche the lots only partly hold", () => {
    const r = rsu({
      quantity: "35",
      unvested: "85",
      lots: [{ quantity: "35", cost: 1, acquired: "2026-01-15" }],
    });
    expect(pendingTranches(r, "2026-07-15")).toEqual([
      { date: "2026-04-15", quantity: "2.5" },
      { date: "2026-07-15", quantity: "7.5" },
    ]);
  });
});

describe("recordVests", () => {
  it("writes one lot per vest date and moves quantity and unvested to match", () => {
    const vests = pendingTranches(rsu(), "2026-04-15").map((t, i) => ({
      ...t,
      perUnit: [14_230_55, 15_000_00][i],
    }));
    const after = recordVests(rsu(), vests);
    expect(after.lots).toEqual([
      // 30 × ₹14,230.55 = ₹4,26,916.50
      { quantity: "30", cost: 4_26_916_50, acquired: "2026-01-15" },
      // 7.5 × ₹15,000 = ₹1,12,500
      { quantity: "7.5", cost: 1_12_500_00, acquired: "2026-04-15" },
    ]);
    expect(after.quantity).toBe("37.5");
    expect(after.unvested).toBe("82.5");
    // The kind schema's "lots add up to the units held" rule still holds.
    expect(assetData.safeParse(after).success).toBe(true);
  });

  it("keeps lots the record already had", () => {
    const before = rsu({
      quantity: "30",
      unvested: "90",
      lots: [{ quantity: "30", cost: 9, acquired: "2026-01-15" }],
    });
    const after = recordVests(before, [
      { date: "2026-04-15", quantity: "7.5", perUnit: 100 },
    ]);
    expect(after.lots?.map((l) => l.quantity)).toEqual(["30", "7.5"]);
    expect(after.quantity).toBe("37.5");
  });
});

describe("lotCost", () => {
  it("rounds half-up to the paisa", () => {
    expect(lotCost("0.5", 1)).toBe(1);
    expect(lotCost("0.4", 1)).toBe(0);
    expect(lotCost("8.33333333", 100_00)).toBe(833_33);
  });
});

describe("latestUnitPrice", () => {
  const file = (
    kind: Universe["kind"],
    currency: string,
    prices: Record<string, string>,
  ): Universe => ({
    kind,
    date: "2026-12-11",
    fetchedAt: "2026-12-12T00:00:00.000Z",
    source: "fixture",
    currency,
    prices,
  });

  it("is the latest price in rupees, through FX", () => {
    const universes = {
      us: file("us", "USD", { GOOG: "170.25" }),
      fx: file("fx", "INR", { USD: "84.5" }),
    };
    // $170.25 × ₹84.5 = ₹14,386.125 → ₹14,386.13
    expect(latestUnitPrice(rsu(), universes)).toBe(14_386_13);
    expect(latestUnitPrice(rsu(), {})).toBeUndefined();
  });
});

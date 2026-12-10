import { describe, expect, it } from "vitest";
import { assetData } from "./records/asset";
import { FULL_BPS, type Lot } from "./records/common";
import { isPriced, type PricedAsset, planSell } from "./sell";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const ID = "1a000000-0000-4000-8000-000000000001";

const L = (quantity: string, cost: number, acquired: string): Lot => ({
  quantity,
  cost,
  acquired,
});

const fund = (quantity: string, lots?: Lot[]): PricedAsset =>
  assetData.parse({
    kind: "mutualFund",
    name: "Nifty 50 Index Fund",
    value: 1_20_000_00,
    owners: [{ memberId: ASHA, shareBps: FULL_BPS }],
    includeInNetWorth: true,
    tags: [],
    asOf: "2026-10-31",
    allocations: [],
    quantity,
    instrument: { source: "amfi", code: "120716" },
    plan: "direct",
    ...(lots ? { lots } : {}),
  }) as PricedAsset;

const LOTS = [
  L("100", 40_000_00, "2024-01-10"),
  L("50", 30_000_00, "2026-06-01"),
];

const ok = (plan: ReturnType<typeof planSell>) => {
  if (!plan.ok) throw new Error(plan.problem);
  return plan;
};

describe("planSell", () => {
  it("consumes FIFO across lots, splits a partial lot, and writes an out leg", () => {
    const plan = ok(
      planSell(fund("150", LOTS), ID, {
        units: "120",
        date: "2026-12-01",
        amount: 96_000_00,
      }),
    );
    expect(plan.data.quantity).toBe("30");
    expect(plan.data.lots).toEqual([L("30", 18_000_00, "2026-06-01")]);
    expect(plan.data.value).toBe(24_000_00); // 1.2 lakh × 30/150
    expect(plan.data.asOf).toBe("2026-12-01");
    expect(assetData.safeParse(plan.data).success).toBe(true);
    expect(plan.leg).toEqual({
      kind: "out",
      accountId: ID,
      amount: 96_000_00,
      date: "2026-12-01",
      description: "Sold 120 units",
    });
    expect(plan.estimated).toBe(true);
    expect(plan.soldOut).toBe(false);
    // Proceeds split by units: 100/120 and 20/120 of ₹96,000.
    expect(plan.parts).toEqual([
      {
        quantity: "100",
        acquired: "2024-01-10",
        cost: 40_000_00,
        proceeds: 80_000_00,
        gain: 40_000_00,
        term: "long",
      },
      {
        quantity: "20",
        acquired: "2026-06-01",
        cost: 12_000_00,
        proceeds: 16_000_00,
        gain: 4_000_00,
        term: "short",
      },
    ]);
  });

  it("sells every unit: 0 units, ₹0, lots dropped, record kept", () => {
    const plan = ok(
      planSell(fund("150", LOTS), ID, {
        units: "150",
        date: "2026-12-01",
        amount: 1_00_000_00,
      }),
    );
    expect(plan.soldOut).toBe(true);
    expect(plan.data.quantity).toBe("0");
    expect(plan.data.value).toBe(0);
    expect("lots" in plan.data).toBe(false);
    expect(assetData.safeParse(plan.data).success).toBe(true);
    const total = plan.parts.reduce((t, p) => t + p.proceeds, 0);
    expect(total).toBe(1_00_000_00);
  });

  it("reduces units only when the holding has no lots", () => {
    const plan = ok(
      planSell(fund("10.5"), ID, {
        units: "0.25",
        date: "2026-12-01",
        amount: 3_000_00,
      }),
    );
    expect(plan.data.quantity).toBe("10.25");
    expect("lots" in plan.data).toBe(false);
    expect(plan.parts).toEqual([]);
    expect(plan.estimated).toBe(false);
  });

  it("blocks overselling, zero units and selling before the lot was bought", () => {
    const sell = (units: string, date = "2026-12-01") =>
      planSell(fund("150", LOTS), ID, { units, date, amount: 1_00 });
    expect(sell("150.00000001")).toEqual({ ok: false, problem: "oversell" });
    expect(sell("0")).toEqual({ ok: false, problem: "noUnits" });
    expect(sell("120", "2026-05-01")).toEqual({
      ok: false,
      problem: "beforeBought",
    });
  });

  it("allows a same-day sell of a lot bought that day (short term)", () => {
    const plan = ok(
      planSell(fund("5", [L("5", 5_000_00, "2026-12-01")]), ID, {
        units: "2",
        date: "2026-12-01",
        amount: 1_500_00,
      }),
    );
    expect(plan.parts).toEqual([
      {
        quantity: "2",
        acquired: "2026-12-01",
        cost: 2_000_00,
        proceeds: 1_500_00,
        gain: -500_00,
        term: "short",
      },
    ]);
    expect(plan.data.lots).toEqual([L("3", 3_000_00, "2026-12-01")]);
  });

  it("knows which assets are priced", () => {
    expect(isPriced(fund("1"))).toBe(true);
    const bank = assetData.parse({
      owners: [{ memberId: ASHA, shareBps: FULL_BPS }],
      includeInNetWorth: true,
      tags: [],
      asOf: "2026-10-31",
      allocations: [],
      kind: "bankAccount",
      name: "Savings",
      value: 1_00,
      accountType: "savings",
    });
    expect(isPriced(bank)).toBe(false);
  });
});

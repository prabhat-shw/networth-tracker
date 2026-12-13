/**
 * Money lent and chit schedules (#299, ADR-0117), hand-computed. Money lent: simple interest
 * by default, or compounded on each yearly anniversary of `asOf`; a repayment settles the
 * interest due first, then principal. Chit: one instalment a month after `asOf`, capped at
 * the chit's length, until the prize month.
 */
import { describe, expect, it } from "vitest";
import { valuation } from "../prices/valuation";
import { type AssetData, assetData } from "../records/asset";
import { accrue, type Leg } from "./accrual";
import { chitWon } from "./lending";

const common = {
  owners: [
    { memberId: "00000000-0000-4000-8000-000000000001", shareBps: 10_000 },
  ],
  includeInNetWorth: true,
  tags: [],
  allocations: [],
};
const asset = (data: Record<string, unknown>): AssetData =>
  assetData.parse({ ...common, name: "Lent", ...data });

/** ₹1 lakh lent on 1 Jan 2025 at 12% a year. */
const lent = (over: Record<string, unknown> = {}) =>
  asset({
    kind: "moneyLent",
    counterparty: "Ravi",
    value: 1_00_000_00,
    asOf: "2025-01-01",
    interestBps: 1200,
    ...over,
  });

const repaid = (date: string, amount: number): Leg => ({
  kind: "out",
  date,
  amount,
});

describe("money lent", () => {
  it("earns simple interest by default", () => {
    expect(accrue(lent(), [], "2025-07-01")?.value).toBe(1_06_000_00);
    expect(accrue(lent(), [], "2026-01-01")).toEqual({
      value: 1_12_000_00,
      through: "2026-01-01",
      carried: false,
    });
    // Two years simple: ₹24,000.
    expect(accrue(lent(), [], "2027-01-01")?.value).toBe(1_24_000_00);
  });

  it("compounds on each yearly anniversary of its base", () => {
    const yearly = lent({ compounding: "yearly" });
    expect(accrue(yearly, [], "2026-01-01")?.value).toBe(1_12_000_00);
    // ₹1,12,000 × 1.12 = ₹1,25,440.
    expect(accrue(yearly, [], "2027-01-01")?.value).toBe(1_25_440_00);
    // Half a year on ₹1,12,000: ₹6,720.
    expect(accrue(yearly, [], "2026-07-01")?.value).toBe(1_18_720_00);
  });

  it("settles interest due before principal", () => {
    // ₹10,000 on 1 Jul: ₹6,000 interest, ₹4,000 principal; then 6% on ₹96,000 = ₹5,760.
    expect(
      accrue(lent(), [repaid("2025-07-01", 10_000_00)], "2026-01-01")?.value,
    ).toBe(1_01_760_00);
    // ₹5,000 on 1 Jul leaves ₹1,000 interest due and the principal whole.
    expect(
      accrue(lent(), [repaid("2025-07-01", 5_000_00)], "2026-01-01")?.value,
    ).toBe(1_07_000_00);
  });

  it("adds money lent later, and never goes below ₹0", () => {
    const more: Leg = { kind: "in", date: "2025-07-01", amount: 50_000_00 };
    // ₹6,000 to 1 Jul, then 6% on ₹1,50,000 = ₹9,000.
    expect(accrue(lent(), [more], "2026-01-01")?.value).toBe(1_65_000_00);
    expect(
      accrue(lent(), [repaid("2025-07-01", 2_00_000_00)], "2026-01-01")?.value,
    ).toBe(0);
  });

  it("ignores legs on or before its base", () => {
    expect(
      accrue(lent(), [repaid("2025-01-01", 10_000_00)], "2026-01-01")?.value,
    ).toBe(1_12_000_00);
  });

  it("without a rate, only repayments move it", () => {
    const free = lent({ interestBps: undefined });
    expect(accrue(free, [], "2026-01-01")).toBeNull();
    expect(
      accrue(free, [repaid("2025-03-01", 30_000_00)], "2026-01-01")?.value,
    ).toBe(70_000_00);
  });
});

/** ₹5,000 a month for 20 months, 4 paid (₹20,000) by 10 Jan 2025. */
const chit = (over: Record<string, unknown> = {}) =>
  asset({
    kind: "chitFund",
    value: 20_000_00,
    asOf: "2025-01-10",
    instalment: 5_000_00,
    monthsPaid: 4,
    monthsTotal: 20,
    ...over,
  });

describe("chit fund", () => {
  it("adds an instalment on each monthly anniversary of its base", () => {
    expect(accrue(chit(), [], "2025-04-09")).toEqual({
      value: 30_000_00,
      through: "2025-03-10",
      carried: false,
    });
    expect(accrue(chit(), [], "2025-01-10")).toEqual({
      value: 20_000_00,
      through: "2025-01-10",
      carried: false,
    });
  });

  it("stops at the chit's last month", () => {
    expect(accrue(chit(), [], "2027-01-01")).toEqual({
      value: 1_00_000_00,
      through: "2026-05-10",
      carried: false,
    });
    expect(accrue(chit({ monthsPaid: 20 }), [], "2027-01-01")).toBeNull();
  });

  it("keeps its typed value once the prize month is reached", () => {
    const prized = chit({ prizeMonth: 7, prizeAmount: 85_000_00 });
    expect(accrue(prized, [], "2025-04-09")?.value).toBe(30_000_00);
    expect(accrue(prized, [], "2025-04-10")).toBeNull();
    expect(accrue(chit({ prizeMonth: 4 }), [], "2025-02-01")).toBeNull();
  });

  it("refuses a prize month past the chit's end", () => {
    expect(() => chit({ prizeMonth: 21 })).toThrow();
  });

  it("is valued as an estimate from its schedule", () => {
    const now = new Date("2025-04-09T06:30:00Z");
    expect(valuation(chit(), {}, now)).toEqual({
      source: "estimated",
      basis: "schedule",
      value: 30_000_00,
      from: "2025-01-10",
      through: "2025-03-10",
      carried: false,
    });
  });
});

describe("won chit (#315, ADR-0113 §8)", () => {
  // Prize taken in month 7: 4 paid on 10 Jan 2025, so the 7th falls due on 10 Apr 2025.
  type Chit = Extract<AssetData, { kind: "chitFund" }>;
  const won = chit({ prizeMonth: 7, prizeAmount: 85_000_00 }) as Chit;

  it("is not won before its prize month, or with none recorded", () => {
    expect(chitWon(won, "2025-04-09")).toBeNull();
    expect(chitWon(chit() as Chit, "2026-01-10")).toBeNull();
  });

  it("owes the instalments still to pay, falling one a month to ₹0", () => {
    // 13 of 20 left × ₹5,000.
    expect(chitWon(won, "2025-04-10")).toEqual({
      owed: 65_000_00,
      through: "2025-04-10",
    });
    expect(chitWon(won, "2026-01-10")).toEqual({
      owed: 20_000_00,
      through: "2026-01-10",
    });
    expect(chitWon(won, "2027-01-01")).toEqual({
      owed: 0,
      through: "2026-05-10",
    });
  });

  it("values the asset at ₹0 with the rest owed, never negative", () => {
    expect(valuation(won, {}, new Date("2025-04-10T06:00:00Z"))).toEqual({
      source: "estimated",
      basis: "schedule",
      value: 0,
      from: "2025-01-10",
      through: "2025-04-10",
      carried: false,
      owed: 65_000_00,
    });
  });
});

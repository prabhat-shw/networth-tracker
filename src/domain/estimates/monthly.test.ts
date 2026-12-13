/**
 * Worked examples, computed by hand. Rules: PPF Scheme 2019 and Sukanya Samriddhi Account
 * Scheme 2019 (interest on the lowest balance between the close of the 5th and the month's
 * end, credited at the year's end); EPF Scheme 1952 para 60 (monthly running balance,
 * contributions from the next month, credited on 31 March). Rates: ADR-0114.
 */
import { describe, expect, it } from "vitest";
import { type AssetData, assetData } from "../records/asset";
import { accrue, type Leg } from "./accrual";

const LAKH = 1_00_000_00;
const common = {
  owners: [
    { memberId: "00000000-0000-4000-8000-000000000001", shareBps: 10_000 },
  ],
  includeInNetWorth: true,
  tags: [],
  allocations: [],
};
const ppf = (value: number, asOf: string): AssetData =>
  assetData.parse({ ...common, kind: "ppf", name: "PPF", value, asOf });
const epf = (value: number, asOf: string): AssetData =>
  assetData.parse({
    ...common,
    kind: "epf",
    name: "EPF",
    value,
    asOf,
    includesVpf: false,
  });
const inLeg = (date: string, amount: number): Leg => ({
  kind: "in",
  date,
  amount,
});

describe("PPF", () => {
  it("a deposit by the 5th earns from its month", () => {
    // ₹2.5 lakh × 7.1% for 12 months = ₹17,750, credited on 31 Mar.
    const a = accrue(
      ppf(LAKH, "2025-04-01"),
      [inLeg("2025-04-05", 1.5 * LAKH)],
      "2026-04-01",
    );
    expect(a).toEqual({
      value: 2_67_750_00,
      through: "2026-03-31",
      carried: false,
    });
  });

  it("a deposit after the 5th misses that month", () => {
    // April on ₹1 lakh (₹591.67) + 11 months on ₹2.5 lakh (₹16,270.83) = ₹16,862.50 → ₹16,863.
    const a = accrue(
      ppf(LAKH, "2025-04-01"),
      [inLeg("2025-04-06", 1.5 * LAKH)],
      "2026-04-01",
    );
    expect(a?.value).toBe(2_66_863_00);
  });

  it("a withdrawal lowers its own month", () => {
    // ₹50,000 earns all 12 months: ₹3,550.
    const a = accrue(
      ppf(LAKH, "2025-04-01"),
      [{ kind: "out", date: "2025-04-20", amount: 50_000_00 }],
      "2026-04-01",
    );
    expect(a?.value).toBe(53_550_00);
  });

  it("mid-year: whole months only, earned but not yet credited", () => {
    // April to September on ₹2.5 lakh: 6 × ₹1,479.17 = ₹8,875.
    const a = accrue(
      ppf(LAKH, "2025-04-01"),
      [inLeg("2025-04-05", 1.5 * LAKH)],
      "2025-10-15",
    );
    expect(a).toEqual({
      value: 2_58_875_00,
      through: "2025-09-30",
      carried: false,
    });
  });

  it("skips the base's own month when it was set after the 5th", () => {
    // May to March: 11 × ₹591.67 = ₹6,508.33 → ₹6,508.
    expect(accrue(ppf(LAKH, "2025-04-10"), [], "2026-04-01")?.value).toBe(
      1_06_508_00,
    );
  });

  it("credits the year's interest into next year's balance", () => {
    // FY25-26: ₹7,100. FY26-27 on ₹1,07,100: ₹7,604.10 → ₹7,604; rate carried after Dec 2026.
    const a = accrue(ppf(LAKH, "2025-04-01"), [], "2027-04-01");
    expect(a).toEqual({
      value: 1_14_704_00,
      through: "2027-03-31",
      carried: true,
    });
  });

  it("is the base on its own day, and null before the rate table", () => {
    expect(accrue(ppf(LAKH, "2025-04-01"), [], "2025-04-01")?.value).toBe(LAKH);
    expect(accrue(ppf(LAKH, "2019-04-01"), [], "2026-04-01")).toBeNull();
  });
});

describe("SSY", () => {
  it("stops earning after maturity", () => {
    const ssy = assetData.parse({
      ...common,
      kind: "sukanyaSamriddhi",
      name: "SSY",
      value: LAKH,
      asOf: "2025-04-01",
      beneficiary: "Daughter",
      maturityDate: "2025-06-30",
    });
    // April to June at 8.2% on ₹1 lakh: ₹2,050, not yet credited.
    expect(accrue(ssy, [], "2026-01-01")?.value).toBe(1_02_050_00);
  });
});

describe("EPF", () => {
  it("contributions earn from the next month", () => {
    // Monthly balances ₹1L, ₹1.1L … ₹2.1L sum to ₹18.6L; × 8.25% ÷ 12 = ₹12,787.50 → ₹12,788.
    const legs = Array.from({ length: 12 }, (_, i) => {
      const month = ((i + 3) % 12) + 1;
      const year = month >= 4 ? 2025 : 2026;
      return inLeg(`${year}-${String(month).padStart(2, "0")}-15`, 10_000_00);
    });
    const a = accrue(epf(LAKH, "2025-04-01"), legs, "2026-04-01");
    expect(a).toEqual({
      value: 2_32_788_00,
      through: "2026-03-31",
      carried: false,
    });
  });

  it("carries FY 2025-26's rate into an undeclared year", () => {
    expect(accrue(epf(LAKH, "2026-04-01"), [], "2026-06-01")).toEqual({
      value: 1_01_375_00,
      through: "2026-05-31",
      carried: true,
    });
  });
});

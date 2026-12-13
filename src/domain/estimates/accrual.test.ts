/**
 * Fixed-rate deposits, hand-computed (and checked with decimal arithmetic). Rules: banks
 * compound cumulative FDs quarterly; Post Office RD compounds quarterly; NSC VIII Issue and
 * KVP compound yearly to maturity; SCSS pays interest on 1 Apr, 1 Jul, 1 Oct and 1 Jan.
 */
import { describe, expect, it } from "vitest";
import { type AssetData, assetData } from "../records/asset";
import { accrue } from "./accrual";

const common = {
  owners: [
    { memberId: "00000000-0000-4000-8000-000000000001", shareBps: 10_000 },
  ],
  includeInNetWorth: true,
  tags: [],
  allocations: [],
};
const asset = (data: Record<string, unknown>): AssetData =>
  assetData.parse({ ...common, name: "Deposit", ...data });

const fd = (over: Record<string, unknown> = {}) =>
  asset({
    kind: "fixedDeposit",
    value: 1_00_000_00,
    asOf: "2025-01-01",
    issuer: "bank",
    payout: "cumulative",
    taxSaver: false,
    autoRenew: false,
    interestBps: 700,
    startDate: "2025-01-01",
    maturityDate: "2026-01-01",
    ...over,
  });

const small = (scheme: string, over: Record<string, unknown> = {}) =>
  asset({
    kind: "smallSavings",
    scheme,
    value: 1_000_00,
    asOf: "2023-04-01",
    startDate: "2023-04-01",
    ...over,
  });

describe("fixed deposit", () => {
  it("compounds quarterly and stops at maturity", () => {
    // ₹1,00,000 × 1.0175⁴ = ₹1,07,185.91.
    expect(accrue(fd(), [], "2026-06-01")).toEqual({
      value: 1_07_185_91,
      through: "2026-01-01",
      carried: false,
    });
  });

  it("adds part of a quarter at the simple rate", () => {
    // 1½ months (1 Jan → 15 Feb 2025) × 7% ÷ 12 = ₹875.
    expect(accrue(fd(), [], "2025-02-15")?.value).toBe(1_00_875_00);
  });

  it("keeps growing past maturity when it renews itself", () => {
    expect(accrue(fd({ autoRenew: true }), [], "2026-04-01")?.value).toBe(
      1_09_061_66,
    );
  });

  it("a payout FD holds its principal plus interest since the last payout", () => {
    const q = fd({ payout: "quarterly" });
    expect(accrue(q, [], "2025-04-01")?.value).toBe(1_00_000_00);
    expect(accrue(q, [], "2025-05-01")?.value).toBe(1_00_583_33);
  });

  it("stays manual without a rate or a start date", () => {
    expect(accrue(fd({ interestBps: undefined }), [], "2025-06-01")).toBeNull();
    expect(accrue(fd({ startDate: undefined }), [], "2025-06-01")).toBeNull();
  });
});

describe("recurring deposit", () => {
  it("adds each instalment and compounds quarterly", () => {
    // Interest to 1 Apr: ₹1,000 × 6.7% × (3 + 2 + 1) ÷ 12 = ₹33.50; then April's ₹1,000.
    const rd = asset({
      kind: "recurringDeposit",
      value: 1_000_00,
      asOf: "2025-01-01",
      instalment: 1_000_00,
      interestBps: 670,
      startDate: "2025-01-01",
      maturityDate: "2030-01-01",
    });
    expect(accrue(rd, [], "2025-04-01")?.value).toBe(4_033_50);
  });
});

describe("NSC, KVP and SCSS", () => {
  it("NSC compounds yearly for five years", () => {
    // ₹1,000 × 1.077⁵ = ₹1,449.03.
    const nsc = small("nsc", { interestBps: 770, maturityDate: "2028-04-01" });
    expect(accrue(nsc, [], "2028-06-01")?.value).toBe(1_449_03);
  });

  it("takes the rate declared on the start date when none is stored", () => {
    const nsc = small("nsc", { maturityDate: "2028-04-01" });
    expect(accrue(nsc, [], "2028-06-01")?.value).toBe(1_449_03);
    expect(
      accrue(
        small("nsc", { startDate: "2019-04-01", asOf: "2019-04-01" }),
        [],
        "2025-01-01",
      ),
    ).toBeNull();
  });

  it("KVP roughly doubles in 115 months", () => {
    // 1.075⁹ × (1 + 7.5% × 7/12): ₹2,001.12, within 0.06% of the scheme's ₹2,000.
    const kvp = small("kvp", { maturityDate: "2032-11-01" });
    expect(accrue(kvp, [], "2033-01-01")).toEqual({
      value: 2_001_12,
      through: "2032-11-01",
      carried: false,
    });
  });

  it("SCSS pays out each calendar quarter", () => {
    const scss = small("scss", {
      value: 10_00_000_00,
      asOf: "2026-01-01",
      startDate: "2026-01-01",
      interestBps: 820,
    });
    // Two months at 8.2%: ₹13,666.67, paid out on 1 Apr.
    expect(accrue(scss, [], "2026-03-01")?.value).toBe(10_13_666_67);
    expect(accrue(scss, [], "2026-04-01")?.value).toBe(10_00_000_00);
    expect(accrue(scss, [], "2026-05-01")?.value).toBe(10_06_833_33);
  });
});

describe("accrue", () => {
  it("leaves other kinds and future bases alone", () => {
    const bank = asset({
      kind: "bankAccount",
      value: 5_000_00,
      asOf: "2025-01-01",
      accountType: "savings",
    });
    expect(accrue(bank, [], "2026-01-01")).toBeNull();
    expect(accrue(fd(), [], "2024-12-31")).toBeNull();
  });
});

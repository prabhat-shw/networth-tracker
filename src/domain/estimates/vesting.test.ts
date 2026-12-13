import { describe, expect, it } from "vitest";
import { type AssetData, assetData } from "../records/asset";
import { type Grant, rsuSplit, vestedUnits } from "./vesting";

// 120 units over 4 years, quarterly, after a 1-year cliff: 16 tranches of 7.5.
const FOUR_YEARS: Grant = {
  granted: "120",
  vestingStart: "2025-01-15",
  schedule: "quarterly",
  vestMonths: 48,
  cliffMonths: 12,
};

describe("vestedUnits", () => {
  it("vests nothing before the cliff, then the tranches due by it at once", () => {
    expect(vestedUnits(FOUR_YEARS, "2025-01-14")).toBe("0");
    expect(vestedUnits(FOUR_YEARS, "2026-01-14")).toBe("0");
    expect(vestedUnits(FOUR_YEARS, "2026-01-15")).toBe("30");
  });

  it("adds a tranche on each vest day, that day included", () => {
    expect(vestedUnits(FOUR_YEARS, "2026-04-14")).toBe("30");
    expect(vestedUnits(FOUR_YEARS, "2026-04-15")).toBe("37.5");
  });

  it("is the whole grant once fully vested, and stays there", () => {
    expect(vestedUnits(FOUR_YEARS, "2029-01-15")).toBe("120");
    expect(vestedUnits(FOUR_YEARS, "2035-06-01")).toBe("120");
  });

  it("vests monthly without a cliff, rounding down until the last tranche", () => {
    const g: Grant = {
      granted: "100",
      vestingStart: "2025-01-31",
      schedule: "monthly",
      vestMonths: 12,
    };
    // 31 Jan + 1 month is 28 Feb.
    expect(vestedUnits(g, "2025-02-27")).toBe("0");
    expect(vestedUnits(g, "2025-02-28")).toBe("8.33333333");
    expect(vestedUnits(g, "2026-01-31")).toBe("100");
  });

  it("vests a short last tranche when the period doesn't divide the months", () => {
    // Yearly over 30 months: tranches at 12, 24 and 30 months.
    const g: Grant = {
      granted: "90",
      vestingStart: "2025-01-01",
      schedule: "yearly",
      vestMonths: 30,
    };
    expect(vestedUnits(g, "2027-01-01")).toBe("60");
    expect(vestedUnits(g, "2027-06-30")).toBe("60");
    expect(vestedUnits(g, "2027-07-01")).toBe("90");
  });
});

describe("rsuSplit", () => {
  const rsu = (extra: object): Extract<AssetData, { kind: "rsu" }> =>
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
      quantity: "5",
      unvested: "7",
      instrument: { source: "us", code: "GOOG" },
      vestingStart: "2025-01-15",
      schedule: "quarterly",
      ...extra,
    }) as Extract<AssetData, { kind: "rsu" }>;

  it("uses the stored pair without a grant", () => {
    expect(rsuSplit(rsu({}), "2027-01-01")).toEqual({
      vested: "5",
      unvested: "7",
    });
  });

  it("derives both from the grant when there is one", () => {
    const r = rsu({ granted: "120", vestMonths: 48, cliffMonths: 12 });
    expect(rsuSplit(r, "2026-04-15")).toEqual({
      vested: "37.5",
      unvested: "82.5",
    });
  });

  it("refuses half a grant and a cliff past the last vest", () => {
    const ok = (extra: object) =>
      assetData.safeParse({ ...rsu({}), ...extra }).success;
    expect(ok({ granted: "120" })).toBe(false);
    expect(ok({ vestMonths: 48 })).toBe(false);
    expect(ok({ granted: "120", vestMonths: 12, cliffMonths: 13 })).toBe(false);
    expect(ok({ granted: "120", vestMonths: 12, cliffMonths: 12 })).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { CAPITAL_GAINS, fyOf, rulesFor } from "./rules";

describe("fyOf", () => {
  it("starts the year on 1 April", () => {
    expect(fyOf("2026-12-06")).toBe("2026-27");
    expect(fyOf("2027-03-31")).toBe("2026-27");
    expect(fyOf("2027-04-01")).toBe("2027-28");
    expect(fyOf("2099-06-01")).toBe("2099-00");
  });
});

describe("rulesFor", () => {
  it("finds the year's own row", () => {
    expect(rulesFor("2024-11-01")).toMatchObject({
      rules: { fy: "2024-25" },
      carried: false,
    });
  });

  it("carries the latest earlier year forward, and says so", () => {
    expect(rulesFor("2030-05-01")).toMatchObject({
      rules: { fy: "2026-27" },
      carried: true,
    });
  });

  it("has nothing before the table starts", () => {
    expect(rulesFor("2024-03-31")).toBeNull();
  });

  it("holds the FY24-25 equity rule as data: 12.5% over ₹1.25 lakh, after 12 months", () => {
    const fy25 = CAPITAL_GAINS.find((r) => r.fy === "2024-25");
    expect(fy25?.classes.equity).toEqual({
      longAfterMonths: 12,
      longRate: 1_250,
      shortRate: 2_000,
      exemption: 1_25_000_00,
    });
    expect(fy25?.classes.vda).toMatchObject({
      longRate: 3_000,
      noSetOff: true,
    });
  });
});

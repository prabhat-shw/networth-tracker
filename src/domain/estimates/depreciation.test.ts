import { describe, expect, it } from "vitest";
import { DEFAULT_DEPRECIATION, depreciate } from "./depreciation";

const LAKH = 1_00_000_00; // ₹1 lakh in paise
const declining = DEFAULT_DEPRECIATION; // 15% a year
const straight = { method: "straightLine", rateBps: 2000 } as const;

describe("depreciate: declining balance", () => {
  it("compounds on each anniversary of the base date", () => {
    // ₹10 lakh → ₹8.5 lakh → ₹7.225 lakh → ₹6,14,125.
    expect(depreciate(10 * LAKH, "2025-01-01", "2026-01-01", declining)).toBe(
      8_50_000_00,
    );
    expect(depreciate(10 * LAKH, "2025-01-01", "2027-01-01", declining)).toBe(
      7_22_500_00,
    );
    expect(depreciate(10 * LAKH, "2025-01-01", "2028-01-01", declining)).toBe(
      6_14_125_00,
    );
  });

  it("falls linearly within a year", () => {
    // Half of year two: ₹8.5 lakh × (1 − 15% × 6/12) = ₹7,86,250.
    expect(depreciate(10 * LAKH, "2025-01-01", "2026-07-01", declining)).toBe(
      7_86_250_00,
    );
    // 15 of January's 31 days: ₹10 lakh × (1 − 15% × (15/31)/12) = ₹9,93,951.61.
    expect(depreciate(10 * LAKH, "2026-01-01", "2026-01-16", declining)).toBe(
      9_93_951_61,
    );
  });

  it("never reaches zero", () => {
    // ₹10 lakh × 0.85³⁰ = ₹7,630.76 (rounded to the paisa).
    const v = depreciate(10 * LAKH, "2000-01-01", "2030-01-01", declining);
    expect(v).toBe(7_630_76);
    expect(v).toBeGreaterThan(0);
  });
});

describe("depreciate: straight line", () => {
  it("loses the same amount each year and stops at zero", () => {
    expect(depreciate(5 * LAKH, "2020-03-15", "2022-03-15", straight)).toBe(
      3 * LAKH,
    );
    expect(depreciate(5 * LAKH, "2020-03-15", "2020-09-15", straight)).toBe(
      4_50_000_00,
    );
    expect(depreciate(5 * LAKH, "2020-03-15", "2025-03-15", straight)).toBe(0);
    expect(depreciate(5 * LAKH, "2020-03-15", "2031-01-01", straight)).toBe(0);
  });
});

describe("depreciate: edges", () => {
  it("is the base on its own day, before it, and for ₹0", () => {
    expect(depreciate(LAKH, "2026-05-01", "2026-05-01", declining)).toBe(LAKH);
    expect(depreciate(LAKH, "2026-05-01", "2026-04-01", declining)).toBe(LAKH);
    expect(depreciate(0, "2020-05-01", "2026-04-01", straight)).toBe(0);
  });

  it("keeps a leap-day base on the month-end clock", () => {
    // 29 Feb 2024 + 12 months = 28 Feb 2025: exactly one year.
    expect(depreciate(LAKH, "2024-02-29", "2025-02-28", declining)).toBe(
      85_000_00,
    );
  });
});

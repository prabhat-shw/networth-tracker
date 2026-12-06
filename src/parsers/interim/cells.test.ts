import { describe, expect, it } from "vitest";
import { dateCell, decimalCell } from "./cells";

describe("decimalCell", () => {
  it("keeps plain and grouped amounts exact", () => {
    expect(decimalCell("125000.5", 2)).toBe("125000.5");
    expect(decimalCell("₹ 12,34,567.89", 2)).toBe("1234567.89");
    expect(decimalCell("500", 2)).toBe("500");
    expect(decimalCell(".5", 2)).toBe("0.5");
  });

  it("rounds float noise half-up by string arithmetic", () => {
    expect(decimalCell("0.30000000000000004", 2)).toBe("0.3");
    expect(decimalCell("125000.49999999999", 2)).toBe("125000.5");
    expect(decimalCell("1234.565", 2)).toBe("1234.57");
    expect(decimalCell("99.995", 2)).toBe("100");
    expect(decimalCell("12.123456789", 8)).toBe("12.12345679");
  });

  it("expands exponents", () => {
    expect(decimalCell("1.5E+7", 2)).toBe("15000000");
    expect(decimalCell("1.23456789012E+11", 2)).toBe("123456789012");
    expect(decimalCell("5E-3", 2)).toBe("0.01");
    expect(decimalCell("4E-3", 2)).toBe("0");
  });

  it("keeps the sign, but not on zero", () => {
    expect(decimalCell("-3", 2)).toBe("-3");
    expect(decimalCell("-0.001", 2)).toBe("0");
  });

  it("refuses what isn't a number", () => {
    for (const bad of ["", "abc", "1.2.3", "1e999", "--1", "₹", "."])
      expect(decimalCell(bad, 2), bad).toBeNull();
  });
});

describe("dateCell", () => {
  it("reads serials, ISO and day-first text", () => {
    expect(dateCell("46112")).toBe("2026-03-31");
    expect(dateCell("46112.75")).toBe("2026-03-31");
    expect(dateCell("2026-03-31")).toBe("2026-03-31");
    expect(dateCell("31/03/2026")).toBe("2026-03-31");
    expect(dateCell("1-4-2026")).toBe("2026-04-01");
  });

  it("uses the 1904 system when the workbook does", () => {
    expect(dateCell("44650", true)).toBe("2026-03-31");
  });

  it("refuses impossible dates and other text", () => {
    for (const bad of ["2026-02-30", "31/02/2026", "13/13/2026", "March", ""])
      expect(dateCell(bad), bad).toBeNull();
  });
});

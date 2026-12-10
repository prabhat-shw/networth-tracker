// Synthetic values only: every ISIN below is invented (ADR-0098 §11).
import { describe, expect, it } from "vitest";
import { anyDate, classifyIsin, isinIn, pickFigures } from "./depository-rows";

describe("depository rows", () => {
  it("classifies ISINs, falling back to the section", () => {
    expect(classifyIsin("INE000A01011", null)).toBe("equity");
    expect(classifyIsin("IN9222C01013", null)).toBe("equity");
    expect(classifyIsin("INF000A01AB4", "equity")).toBe("mutualFund");
    expect(classifyIsin("INE222C07015", null)).toBe("bond");
    expect(classifyIsin("IN0020990011", null)).toBe("bond");
    expect(classifyIsin("INE333D03019", "other")).toBe("other");
    expect(classifyIsin("INE333D03019", null)).toBe("other");
    expect(classifyIsin("US0000000001", "equity")).toBe("equity");
  });

  it("finds ISINs but not all-letter words", () => {
    expect(isinIn("x INE000A01011 y")).toBe("INE000A01011");
    expect(isinIn("INFORMATIONS1")).toBeNull();
    expect(isinIn("ABCDEFGHIJK1")).toBeNull();
  });

  it("picks quantity, price and value by their product", () => {
    expect(pickFigures(["10.00", "50", "1,234.55", "61,727.50"])).toEqual({
      quantity: "50",
      price: "1234.55",
      value: 6_172_750,
    });
    expect(pickFigures(["3", "0.00", "0.00"])).toEqual({
      quantity: "3",
      price: "0.00",
      value: 0,
    });
    expect(pickFigures(["12", "1,500.00"])).toEqual({
      quantity: "12",
      value: 150_000,
    });
    expect(pickFigures(["7", "15.25", "99,999.00"])).toBeNull();
    expect(pickFigures(["(5)", "10.00", "50.00"])).toBeNull();
  });

  it("reads three date forms and refuses unreal ones", () => {
    expect(anyDate("01-Apr-2024")).toBe("2024-04-01");
    expect(anyDate("1/4/2024")).toBe("2024-04-01");
    expect(anyDate("30-11-2024")).toBe("2024-11-30");
    expect(anyDate("31-02-2024")).toBeNull();
    expect(anyDate("31-Feb-2024")).toBeNull();
  });
});

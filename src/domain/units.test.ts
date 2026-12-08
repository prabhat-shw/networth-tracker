import { describe, expect, it } from "vitest";
import { readQuantity } from "./units";

describe("readQuantity (#239)", () => {
  it("reads typed units, grouped or not, as a stored quantity", () => {
    expect(readQuantity("1,850.442")).toBe("1850.442");
    expect(readQuantity("1,00,000")).toBe("100000");
    expect(readQuantity("0.12345678")).toBe("0.12345678");
    expect(readQuantity(" 12.5 ")).toBe("12.5");
  });

  it("refuses what the schema would", () => {
    for (const bad of ["", "-1", "1.123456789", "01", "18,50", "abc", "1e5"])
      expect(readQuantity(bad), bad).toBeNull();
  });
});

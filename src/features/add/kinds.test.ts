import { describe, expect, it } from "vitest";
import {
  BUCKETS,
  bpsToPercent,
  KIND_OPTIONS,
  optionFor,
  optionsIn,
  searchKinds,
} from "./kinds";

describe("kind options", () => {
  it("places every kind in a bucket, with a label", () => {
    for (const b of BUCKETS) expect(optionsIn(b).length).toBeGreaterThan(0);
    expect(KIND_OPTIONS).toHaveLength(32);
    expect(optionFor("creditCard")?.type).toBe("liability");
  });
});

describe("searchKinds", () => {
  it("matches every word against the label and bucket", () => {
    expect(searchKinds("fixed").map((o) => o.kind)).toEqual(["fixedDeposit"]);
    expect(searchKinds("card credit").map((o) => o.kind)).toEqual([
      "creditCard",
    ]);
    expect(searchKinds("retirement").length).toBeGreaterThan(3);
  });

  it("finds nothing for nonsense or an empty query", () => {
    expect(searchKinds("platypus fund")).toEqual([]);
    expect(searchKinds("  ")).toEqual([]);
  });
});

describe("bpsToPercent", () => {
  it("formats basis points back without trailing zeros", () => {
    expect(bpsToPercent(5000)).toBe("50");
    expect(bpsToPercent(3333)).toBe("33.33");
    expect(bpsToPercent(50)).toBe("0.5");
    expect(bpsToPercent(10_000)).toBe("100");
  });
});

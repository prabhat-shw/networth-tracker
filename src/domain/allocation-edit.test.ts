import { describe, expect, it } from "vitest";
import { readDrafts, remainder, tagRemainder } from "./allocation-edit";
import { allocatedPaise } from "./records/common";

const A = "9a000000-0000-4000-8000-000000000001";
const B = "9a000000-0000-4000-8000-000000000002";

describe("readDrafts", () => {
  it("reads percent and fixed rows and drops the zero ones", () => {
    expect(
      readDrafts(
        [
          { goalId: A, mode: "percent", bps: 6000 },
          { goalId: B, mode: "fixed", amount: 0 },
        ],
        100_000_00,
      ),
    ).toEqual({
      ok: true,
      allocations: [{ goalId: A, mode: "percent", bps: 6000 }],
    });
  });

  it("refuses an unreadable row", () => {
    expect(
      readDrafts([{ goalId: A, mode: "fixed", amount: null }], 1000),
    ).toEqual({ ok: false, problem: "unreadable" });
  });

  it("refuses percent rows over 100%", () => {
    expect(
      readDrafts(
        [
          { goalId: A, mode: "percent", bps: 6000 },
          { goalId: B, mode: "percent", bps: 4001 },
        ],
        1000,
      ),
    ).toEqual({ ok: false, problem: "overPercent" });
  });

  it("refuses fixed and percent together claiming more than the value", () => {
    expect(
      readDrafts(
        [
          { goalId: A, mode: "percent", bps: 5000 },
          { goalId: B, mode: "fixed", amount: 50_001 },
        ],
        100_000,
      ),
    ).toEqual({ ok: false, problem: "overValue" });
    expect(
      readDrafts(
        [
          { goalId: A, mode: "percent", bps: 5000 },
          { goalId: B, mode: "fixed", amount: 50_000 },
        ],
        100_000,
      ).ok,
    ).toBe(true);
  });
});

describe("remainder", () => {
  it("is what no goal claims, in paise and bps", () => {
    expect(
      remainder([{ goalId: A, mode: "percent", bps: 8800 }], 1_00_000),
    ).toEqual({ paise: 12_000, bps: 1200 });
  });

  it("is zero for a worthless record and never negative", () => {
    expect(remainder([], 0)).toEqual({ paise: 0, bps: 0 });
    expect(remainder([{ goalId: A, mode: "fixed", amount: 500 }], 100)).toEqual(
      { paise: 0, bps: 0 },
    );
  });
});

describe("tagRemainder", () => {
  it("tags an untagged record 100% to the goal", () => {
    expect(tagRemainder([], 1_00_001, A)).toEqual([
      { goalId: A, mode: "percent", bps: 10_000 },
    ]);
  });

  it("tops up a goal already tagged by percent", () => {
    expect(
      tagRemainder(
        [
          { goalId: A, mode: "percent", bps: 3000 },
          { goalId: B, mode: "percent", bps: 2000 },
        ],
        1000,
        A,
      ),
    ).toEqual([
      { goalId: B, mode: "percent", bps: 2000 },
      { goalId: A, mode: "percent", bps: 8000 },
    ]);
  });

  it("uses an exact fixed amount once a fixed earmark is involved", () => {
    const value = 1_00_001;
    const out = tagRemainder(
      [
        { goalId: B, mode: "fixed", amount: 50_000 },
        { goalId: A, mode: "percent", bps: 3333 },
      ],
      value,
      A,
    );
    expect(out).toEqual([
      { goalId: B, mode: "fixed", amount: 50_000 },
      { goalId: A, mode: "fixed", amount: 50_001 },
    ]);
    expect(allocatedPaise(out, value)).toBe(value);
  });

  it("changes nothing when the record is fully tagged", () => {
    const list = [{ goalId: B, mode: "percent" as const, bps: 10_000 }];
    expect(tagRemainder(list, 500, A)).toEqual(list);
  });
});

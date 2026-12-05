import { describe, expect, it } from "vitest";
import { lacksNominee, MAX_NOMINEE_GAPS, nomineeGaps } from "./nominees";
import type { Holding } from "./shape";

const LAKH = 1_00_000_00;
const held = (
  id: string,
  value: number,
  more: Partial<Holding> = {},
): Holding => ({
  id,
  name: id.toUpperCase(),
  kind: "bankAccount",
  value,
  asOf: "2026-12-01",
  earmarked: 0,
  ...more,
});

describe("nomineeGaps", () => {
  it("lists un-nominated assets by value, largest first, with their share", () => {
    const g = nomineeGaps([
      held("fd", 2 * LAKH, { kind: "fixedDeposit" }),
      held("mf", 5 * LAKH, { kind: "mutualFund", nominated: true }),
      held("sb", 3 * LAKH),
    ]);
    expect(g.items).toEqual([
      { id: "sb", name: "SB", value: 3 * LAKH, bps: 3000 },
      { id: "fd", name: "FD", value: 2 * LAKH, bps: 2000 },
    ]);
    expect(g.total).toBe(5 * LAKH);
    expect(g.more).toBe(0);
    expect(g.dismissed).toBe(0);
  });

  it("skips kinds no one can nominate on, and zero values", () => {
    const g = nomineeGaps([
      held("cash", LAKH, { kind: "cash" }),
      held("lent", LAKH, { kind: "moneyLent" }),
      held("empty", 0),
      held("ppf", LAKH, { kind: "ppf" }),
    ]);
    expect(g.items.map((i) => i.id)).toEqual(["ppf"]);
  });

  it("ties break by name", () => {
    const g = nomineeGaps([held("b", LAKH), held("a", LAKH)]);
    expect(g.items.map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("caps the list and counts the rest, whose value stays in the total", () => {
    const many = Array.from({ length: MAX_NOMINEE_GAPS + 2 }, (_, i) =>
      held(`a${i}`, (i + 1) * LAKH),
    );
    const g = nomineeGaps(many);
    expect(g.items).toHaveLength(MAX_NOMINEE_GAPS);
    expect(g.items[0]?.id).toBe(`a${MAX_NOMINEE_GAPS + 1}`);
    expect(g.more).toBe(2);
    expect(g.total).toBe(28 * LAKH);
  });

  it("leaves dismissed assets out and counts them", () => {
    const g = nomineeGaps(
      [held("a", LAKH), held("b", 2 * LAKH)],
      new Set(["b"]),
    );
    expect(g.items.map((i) => i.id)).toEqual(["a"]);
    expect(g.total).toBe(LAKH);
    expect(g.dismissed).toBe(1);
  });

  it("is empty when every asset names someone", () => {
    expect(nomineeGaps([held("a", LAKH, { nominated: true })])).toEqual({
      items: [],
      more: 0,
      total: 0,
      dismissed: 0,
    });
  });
});

describe("lacksNominee", () => {
  const asset = { kind: "stock" as const, includeInNetWorth: true };
  it("flags a valued asset with no nominee", () => {
    expect(lacksNominee(asset, LAKH)).toBe(true);
    expect(lacksNominee({ ...asset, nominees: [] }, LAKH)).toBe(true);
  });
  it("is quiet when nominated, empty, outside net worth, exempt or dismissed", () => {
    expect(lacksNominee({ ...asset, nominees: [{}] }, LAKH)).toBe(false);
    expect(lacksNominee(asset, 0)).toBe(false);
    expect(lacksNominee({ ...asset, includeInNetWorth: false }, LAKH)).toBe(
      false,
    );
    expect(lacksNominee({ ...asset, kind: "cash" }, LAKH)).toBe(false);
    expect(lacksNominee(asset, LAKH, new Set(["x"]), "x")).toBe(false);
  });
});

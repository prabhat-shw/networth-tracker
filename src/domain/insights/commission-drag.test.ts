import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseAmfi } from "../prices/amfi";
import type { Universe } from "../prices/universe";
import { type AssetData, assetData } from "../records/asset";
import {
  commissionDrag,
  type DragHolding,
  directTwins,
  MIN_WINDOW_DAYS,
} from "./commission-drag";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";

const amfi = (
  date: string,
  prices: Record<string, string>,
  names: Record<string, string> = {},
): Universe => ({
  kind: "amfi",
  date,
  fetchedAt: `${date}T18:00:00.000Z`,
  source: "test",
  currency: "INR",
  prices,
  names,
});

// Real AMFI scheme names, in the three styles the file uses.
const NAMES = {
  "1": "Parag Parikh Flexi Cap Fund - Regular Plan - Growth",
  "2": "Parag Parikh Flexi Cap Fund - Direct Plan - Growth",
  "3": "ICICI Prudential Bluechip Fund - Growth",
  "4": "ICICI Prudential Bluechip Fund - Direct Plan - Growth",
  "5": "HDFC Flexi Cap Fund - Growth Option - Regular Plan",
  "6": "HDFC Flexi Cap Fund - Growth Option - Direct Plan",
  "7": "HDFC Flexi Cap Fund - IDCW Option - Regular Plan",
  "8": "SBI Contra Fund - Regular Plan - Growth",
};

describe("directTwins", () => {
  it("pairs real regular and direct names, whatever the style", () => {
    const twins = directTwins(amfi("2026-12-01", {}, NAMES));
    expect(twins.get("1")).toBe("2");
    expect(twins.get("3")).toBe("4");
    expect(twins.get("5")).toBe("6");
  });

  it("never pairs across options, and leaves a regular without a twin out", () => {
    const twins = directTwins(amfi("2026-12-01", {}, NAMES));
    expect(twins.has("7")).toBe(false);
    expect(twins.has("8")).toBe(false);
    expect(twins.has("2")).toBe(false);
  });

  it("pairs on AMFI's real file, picking the lowest of two direct codes", () => {
    const text = readFileSync(
      new URL("../prices/fixtures/amfi-navall-2026-10-30.txt", import.meta.url),
      "utf8",
    );
    const { universe } = parseAmfi(text, "2026-10-30T18:00:00.000Z");
    const twins = directTwins(universe);
    // Axis Children's Fund · Regular Plan · Growth Option → Direct Plan · Growth Option.
    expect(twins.get("135759")).toBe("135762");
    // Franklin India Credit Risk Fund (segregated portfolio 3), Regular → Direct.
    expect(twins.get("148303")).toBe("148304");
  });
});

const fund = (
  code: string,
  fields: Partial<{
    quantity: string;
    plan: "regular" | "direct";
    lots: { quantity: string; cost: number; acquired: string }[];
  }> = {},
): AssetData =>
  assetData.parse({
    kind: "mutualFund",
    owners: [{ memberId: ASHA, shareBps: 10_000 }],
    includeInNetWorth: true,
    tags: [],
    asOf: "2026-12-01",
    allocations: [],
    name: `Fund ${code}`,
    value: 1,
    plan: "regular",
    quantity: "100",
    instrument: { source: "amfi", code },
    ...fields,
  });

const held = (data: AssetData, id = "a"): DragHolding => ({ id, data });

// Regular grew 10%, direct 11.1%: direct is 1% ahead over 334 days.
const BASE = amfi("2026-01-01", { "1": "100", "2": "100" }, NAMES);
const TODAY = amfi("2026-12-01", { "1": "110", "2": "111.1" }, NAMES);

describe("commissionDrag", () => {
  it("compares the whole window when a fund has no lots", () => {
    const r = commissionDrag([held(fund("1"))], TODAY, BASE);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    // 100 units × ₹110 = ₹11,000; 1% of that is ₹110.
    expect(r.drag.lines[0]).toMatchObject({
      value: 1_100_000,
      drag: 11_000,
      since: "2026-01-01",
      twin: NAMES["2"],
    });
    expect(r.drag.total).toBe(11_000);
    expect(r.drag.baseline).toBe("2026-01-01");
  });

  it("spreads the gap per day for a lot bought after the baseline", () => {
    const data = fund("1", {
      quantity: "10",
      lots: [{ quantity: "10", cost: 100_000, acquired: "2026-06-17" }],
    });
    const r = commissionDrag([held(data)], TODAY, BASE);
    if (r.status !== "ok") throw new Error(r.status);
    // 167 of 334 days: ₹1,100 × (√1.01 − 1) = 548.6 paise.
    expect(r.drag.lines[0]).toMatchObject({ drag: 549, since: "2026-06-17" });
  });

  it("adds lots before and after the baseline", () => {
    const data = fund("1", {
      quantity: "110",
      lots: [
        { quantity: "100", cost: 900_000, acquired: "2025-03-01" },
        { quantity: "10", cost: 100_000, acquired: "2026-06-17" },
      ],
    });
    const r = commissionDrag([held(data)], TODAY, BASE);
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.drag.lines[0]).toMatchObject({
      value: 1_210_000,
      drag: 11_549,
      since: "2026-01-01",
    });
  });

  it("treats a code with a direct twin as regular, whatever the plan field", () => {
    const r = commissionDrag(
      [held(fund("1", { plan: "direct" }))],
      TODAY,
      BASE,
    );
    expect(r.status).toBe("ok");
  });

  it("has nothing to say without a regular fund", () => {
    expect(
      commissionDrag([held(fund("2", { plan: "direct" }))], TODAY, BASE),
    ).toEqual({ status: "none" });
  });

  it("counts a regular fund it can't pair, or can't price", () => {
    const r = commissionDrag(
      [held(fund("8"), "a"), held(fund("3"), "b"), held(fund("1"), "c")],
      TODAY,
      BASE,
    );
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.drag.unpaired).toBe(2);
    expect(r.drag.lines.map((l) => l.id)).toEqual(["c"]);
  });

  it("waits for a month of history, and says when it will have it", () => {
    const base = amfi("2026-11-20", { "1": "100", "2": "100" }, NAMES);
    expect(commissionDrag([held(fund("1"))], TODAY, base)).toEqual({
      status: "short",
      readyOn: "2026-12-20",
    });
    expect(MIN_WINDOW_DAYS).toBe(30);
  });
});

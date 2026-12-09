import { describe, expect, it } from "vitest";
import { type AssetData, assetData } from "../records/asset";
import {
  addMonths,
  estimateTax,
  type TaxHolding,
  taxClass,
  taxClassOfCategory,
} from "./capital-gains";
import { CAPITAL_GAINS, type FyRules } from "./rules";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const BALA = "0b000000-0000-4000-8000-0000000000b1";
const TODAY = "2026-12-06";
const RS = 100; // paise per rupee

const asset = (
  fields: object,
  owners = [{ memberId: ASHA, shareBps: 10_000 }],
): AssetData =>
  assetData.parse({
    owners,
    includeInNetWorth: true,
    tags: [],
    asOf: "2026-12-01",
    allocations: [],
    name: "Fixture",
    value: 1,
    ...fields,
  });

type LotIn = {
  quantity: string;
  cost: number;
  acquired: string;
  fmv2018?: number;
};
const units = (lots: LotIn[]) =>
  String(lots.reduce((t, l) => t + Number(l.quantity), 0));

const fund = (
  name: string,
  lots: LotIn[],
  owners?: { memberId: string; shareBps: number }[],
) =>
  asset(
    {
      kind: "mutualFund",
      name,
      plan: "direct",
      quantity: units(lots),
      instrument: { source: "amfi", code: "119551" },
      lots,
    },
    owners,
  );
const share = (
  kind: "stock" | "usStock" | "crypto",
  source: string,
  lots: LotIn[],
) =>
  asset({
    kind,
    quantity: units(lots),
    instrument: { source, code: "X" },
    lots,
  });

const at = (data: AssetData, rupees: number): TaxHolding => ({
  data,
  value: rupees * RS,
});
const lot = (
  rupees: number,
  acquired: string,
  quantity = "10",
  fmv2018?: number,
): LotIn => ({
  quantity,
  cost: rupees * RS,
  acquired,
  ...(fmv2018 === undefined ? {} : { fmv2018: fmv2018 * RS }),
});
const tax = (hs: TaxHolding[], slab?: number, table?: readonly FyRules[]) =>
  estimateTax(hs, TODAY, slab, table);

describe("estimateTax: equity", () => {
  it("taxes long-term gains at 12.5% + cess over the ₹1.25 lakh exemption", () => {
    // (₹4L − ₹1L − ₹1.25L) × 12.5% × 1.04 = ₹22,750
    const e = tax([
      at(fund("Flexi Cap Fund", [lot(1_00_000, "2024-01-10")]), 4_00_000),
    ]);
    expect(e?.total).toBe(22_750 * RS);
    expect(e?.lines).toEqual([
      {
        cls: "equity",
        term: "long",
        rate: 1_250,
        gain: 3_00_000 * RS,
        exemption: 1_25_000 * RS,
        tax: 22_750 * RS,
      },
    ]);
    expect(e).toMatchObject({
      fy: "2026-27",
      carried: false,
      covered: 1,
      withoutLots: 0,
    });
  });

  it("taxes short-term gains at 20% + cess with no exemption", () => {
    const e = tax([
      at(fund("Flexi Cap Fund", [lot(1_00_000, "2026-06-01")]), 1_10_000),
    ]);
    expect(e?.total).toBe(2_080 * RS);
  });

  it("is long-term only after more than 12 months", () => {
    const on = tax([
      at(fund("Index Fund", [lot(1_00_000, "2025-12-06")]), 1_10_000),
    ]);
    const past = tax([
      at(fund("Index Fund", [lot(1_00_000, "2025-12-05")]), 1_10_000),
    ]);
    expect(on?.lines[0]?.term).toBe("short");
    expect(past?.lines[0]?.term).toBe("long");
  });

  it("splits today's value across lots by units and taxes each by its own age", () => {
    // Each lot fetches ₹1.5L: long gain ₹1L (exempt), short gain ₹50k → ₹10,400.
    const h = fund("Flexi Cap Fund", [
      lot(1_00_000, "2026-06-01", "50"),
      lot(50_000, "2024-01-10", "50"),
    ]);
    const e = tax([at(h, 3_00_000)]);
    expect(e?.total).toBe(10_400 * RS);
    expect(e?.lines.map((l) => [l.term, l.gain, l.tax])).toEqual([
      ["long", 1_00_000 * RS, 0],
      ["short", 50_000 * RS, 10_400 * RS],
    ]);
  });

  it("grandfathers lots bought by 31 Jan 2018 at that day's value, capped at the sale", () => {
    const old = (fmv: number) =>
      share("stock", "nse", [lot(10_000, "2017-06-01", "10", fmv)]);
    expect(tax([at(old(50_000), 80_000)])?.lines[0]?.gain).toBe(30_000 * RS);
    expect(tax([at(old(1_00_000), 80_000)])?.lines).toEqual([]);
  });

  it("gives each owner their own exemption on a joint holding", () => {
    // ₹5L gain, 60/40: Asha (3L − 1.25L) → ₹22,750; Bala (2L − 1.25L) → ₹9,750.
    const joint = fund(
      "Flexi Cap Fund",
      [lot(1_00_000, "2024-01-10")],
      [
        { memberId: ASHA, shareBps: 6_000 },
        { memberId: BALA, shareBps: 4_000 },
      ],
    );
    const e = tax([at(joint, 6_00_000)]);
    expect(e?.byMember.get(ASHA)).toBe(22_750 * RS);
    expect(e?.byMember.get(BALA)).toBe(9_750 * RS);
    expect(e?.total).toBe(32_500 * RS);
  });

  it("sets a loss off against a gain of the same class and term", () => {
    const e = tax([
      at(fund("Flexi Cap Fund", [lot(1_00_000, "2026-06-01")]), 1_10_000),
      at(share("stock", "nse", [lot(10_000, "2026-06-01")]), 6_000),
    ]);
    expect(e?.total).toBe(1_248 * RS); // ₹6,000 × 20.8%
  });
});

describe("estimateTax: other classes", () => {
  it("taxes debt funds at slab from Apr 2023, and older lots over 24 months at 12.5%", () => {
    const debt = (acquired: string) =>
      tax([at(fund("HDFC Liquid Fund", [lot(1_00_000, acquired)]), 1_20_000)]);
    expect(debt("2023-05-01")?.lines).toEqual([
      {
        cls: "debt",
        term: "short",
        rate: "slab",
        gain: 20_000 * RS,
        exemption: 0,
        tax: 6_240 * RS,
      },
    ]);
    expect(debt("2022-01-01")?.total).toBe(2_600 * RS);
  });

  it("taxes short-term foreign shares at the assumed slab", () => {
    const h = at(
      share("usStock", "us", [lot(1_00_000, "2026-01-01")]),
      1_10_000,
    );
    expect(tax([h])?.total).toBe(3_120 * RS);
    expect(tax([h], 2_000)?.total).toBe(2_080 * RS);
  });

  it("taxes crypto at 30% and never sets a loss off", () => {
    const e = tax([
      at(share("crypto", "crypto", [lot(10_000, "2020-01-01")]), 20_000),
      at(share("crypto", "crypto", [lot(10_000, "2026-01-01")]), 5_000),
    ]);
    expect(e?.total).toBe(3_120 * RS);
  });

  it("rounds once per person and line, half-up, and keeps the paise of a split value", () => {
    // ₹1.00 over three equal lots of zero cost: 33 + 33 + 34 paise, then 100 × 20.8% = 20.8 → 21.
    const h = fund("Flexi Cap Fund", [
      lot(0, "2026-06-01", "1"),
      lot(0, "2026-06-01", "1"),
      lot(0, "2026-06-01", "1"),
    ]);
    const e = tax([{ data: h, value: 100 }]);
    expect(e?.lines[0]?.gain).toBe(100);
    expect(e?.total).toBe(21);
  });
});

describe("estimateTax: coverage and the table", () => {
  it("counts priced holdings without lots and skips everything else", () => {
    const bare = asset({
      kind: "stock",
      quantity: "1",
      instrument: { source: "nse", code: "INFY" },
    });
    const bank = asset({ kind: "bankAccount", accountType: "savings" });
    const outside = {
      ...fund("Flexi Cap Fund", [lot(1, "2020-01-01")]),
      includeInNetWorth: false,
    };
    const e = tax([at(bare, 10), at(bank, 10), at(outside, 10_00_000)]);
    expect(e).toMatchObject({
      total: 0,
      covered: 0,
      withoutLots: 1,
      lines: [],
    });
  });

  it("reads rates only from the table", () => {
    const base = CAPITAL_GAINS.at(-1) as FyRules;
    const table: FyRules[] = [
      {
        ...base,
        fy: "2026-27",
        classes: {
          ...base.classes,
          equity: { ...base.classes.equity, shortRate: 1_500 },
        },
      },
    ];
    const h = at(
      fund("Flexi Cap Fund", [lot(1_00_000, "2026-06-01")]),
      1_10_000,
    );
    expect(tax([h], undefined, table)?.total).toBe(1_560 * RS);
  });

  it("has no estimate before the table starts", () => {
    expect(estimateTax([], "2024-01-01")).toBeNull();
  });
});

describe("taxClassOfCategory (ADR-0104)", () => {
  it.each([
    ["Equity Scheme - Large Cap Fund", "equity"],
    ["Equity Scheme - Flexi Cap Fund", "equity"],
    ["Equity Scheme - ELSS", "equity"],
    ["ELSS", "equity"],
    ["Hybrid Scheme - Aggressive Hybrid Fund", "equity"],
    ["Hybrid Scheme - Arbitrage Fund", "equity"],
    ["Hybrid Scheme - Equity Savings", "equity"],
    [
      "Hybrid Scheme - Dynamic Asset Allocation or Balanced Advantage",
      "equity",
    ],
    ["Hybrid Scheme - Balanced Hybrid Fund", "other"],
    ["Hybrid Scheme - Multi Asset Allocation", "other"],
    ["Hybrid Scheme - Conservative Hybrid Fund", "debt"],
    ["Debt Scheme - Liquid Fund", "debt"],
    ["Debt Scheme - Banking and PSU Fund", "debt"],
    ["Debt Scheme - Gilt Fund with 10 year constant duration", "debt"],
    ["Income", "debt"],
    ["Other Scheme - FoF Overseas", "other"],
    ["Other Scheme - Gold ETF", "other"],
    ["Equity Scheme - Sectoral/ Thematic", undefined],
    ["Other Scheme - Index Funds", undefined],
    ["Other Scheme - Other  ETFs", undefined],
    ["Other Scheme - FoF Domestic", undefined],
    ["Solution Oriented Scheme - Retirement Fund", undefined],
    ["Growth", undefined],
  ])("%s → %s", (category, cls) => {
    expect(taxClassOfCategory(category)).toBe(cls);
  });

  it("decides a fund's class before its name does", () => {
    const flexi = fund("Flexi Cap Fund", [lot(1_00_000, "2024-01-10")]);
    expect(taxClass(flexi, "Debt Scheme - Liquid Fund")).toBe("debt");
    expect(taxClass(flexi, "Other Scheme - Index Funds")).toBe("equity");
    expect(
      taxClass(
        fund("Alpha US Tech Fund", [lot(1, "2024-01-01")]),
        "Equity Scheme - Sectoral/ Thematic",
      ),
    ).toBe("other");
  });

  it("makes estimateTax tax a fund by its category", () => {
    // A liquid fund bought after 1 Apr 2023 is short-term at slab: ₹3L × 30% × 1.04
    const h = at(
      fund("Flexi Cap Fund", [lot(1_00_000, "2024-01-10")]),
      4_00_000,
    );
    const byName = tax([h]);
    const byCategory = tax([{ ...h, category: "Debt Scheme - Liquid Fund" }]);
    expect(byName?.lines[0]).toMatchObject({ cls: "equity", term: "long" });
    expect(byCategory?.lines[0]).toMatchObject({ cls: "debt", term: "short" });
    expect(byCategory?.total).toBe(93_600 * RS);
  });
});

describe("taxClass", () => {
  const mf = (name: string) => taxClass(fund(name, [lot(1, "2024-01-01")]));
  it("reads a fund's class from its name, equity by default", () => {
    expect(mf("Parag Parikh Flexi Cap Fund - Direct Growth")).toBe("equity");
    expect(mf("ICICI Prudential Gilt Fund")).toBe("debt");
    expect(mf("Axis Banking & PSU Debt Fund")).toBe("debt");
    expect(mf("Motilal Oswal Nasdaq 100 FOF")).toBe("other");
    expect(mf("SBI Gold Fund")).toBe("other");
  });
  it("takes listed shares as equity and overseas ones as other", () => {
    expect(taxClass(share("stock", "bse", [lot(1, "2024-01-01")]))).toBe(
      "equity",
    );
    expect(taxClass(share("usStock", "us", [lot(1, "2024-01-01")]))).toBe(
      "other",
    );
    expect(taxClass(share("crypto", "crypto", [lot(1, "2024-01-01")]))).toBe(
      "vda",
    );
  });
});

describe("addMonths", () => {
  it("clamps to the month's end", () => {
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2024-11-15", 12)).toBe("2025-11-15");
    expect(addMonths("2024-11-15", 26)).toBe("2027-01-15");
  });
});

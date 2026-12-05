import { describe, expect, it } from "vitest";
import type { AssetData } from "../records/asset";
import {
  concentration,
  type Holding,
  holdingOf,
  LIQUIDITY_TIER,
  liquidityLadder,
  MAX_INSTITUTIONS,
  TIERS,
} from "./shape";

const LAKH = 1_00_000_00;
let n = 0;
const h = (
  over: Partial<Holding> & Pick<Holding, "kind" | "value">,
): Holding => ({
  id: `h${++n}`,
  name: over.kind,
  asOf: "2026-12-01",
  earmarked: 0,
  ...over,
});

describe("holdingOf", () => {
  const base = {
    owners: [
      { memberId: "0a000000-0000-4000-8000-0000000000a1", shareBps: 10_000 },
    ],
    includeInNetWorth: true,
    tags: [],
    asOf: "2026-11-01",
    allocations: [
      {
        goalId: "1a000000-0000-4000-8000-000000000001",
        mode: "fixed" as const,
        amount: 50 * LAKH,
      },
    ],
    kind: "stock" as const,
    name: "Infosys",
    value: 10 * LAKH,
    quantity: "10",
    instrument: { source: "nse" as const, code: "INFY" },
    institution: "  Zerodha ",
  } satisfies AssetData;

  it("takes the valuation, caps the earmark and keys the instrument", () => {
    const out = holdingOf("a", base, {
      source: "market",
      value: 20 * LAKH,
      asOf: "2026-12-04",
      stale: false,
    });
    expect(out).toEqual({
      id: "a",
      name: "Infosys",
      kind: "stock",
      value: 20 * LAKH,
      institution: "Zerodha",
      asOf: "2026-11-01",
      price: { asOf: "2026-12-04", stale: false },
      earmarked: 20 * LAKH,
      instrument: "nse:INFY",
    });
  });

  it("drops a record outside net worth", () => {
    const v = { source: "manual", value: 1, priceable: true } as const;
    expect(holdingOf("a", { ...base, includeInNetWorth: false }, v)).toBeNull();
  });
});

describe("liquidityLadder", () => {
  it("puts every kind in one tier", () => {
    for (const t of Object.values(LIQUIDITY_TIER)) expect(TIERS).toContain(t);
  });

  it("sums the tiers to total assets, fastest first, with earmarks", () => {
    const l = liquidityLadder([
      h({ kind: "realEstate", value: 70 * LAKH }),
      h({ kind: "bankAccount", value: 3 * LAKH, earmarked: 1 * LAKH }),
      h({ kind: "mutualFund", value: 10 * LAKH, earmarked: 4 * LAKH }),
      h({ kind: "preciousMetal", value: 2 * LAKH }),
      h({ kind: "epf", value: 15 * LAKH }),
      h({ kind: "insurance", value: 0 }),
    ]);
    expect(l.tiers).toEqual([
      { tier: "today", amount: 3 * LAKH, earmarked: 1 * LAKH },
      { tier: "month", amount: 12 * LAKH, earmarked: 4 * LAKH },
      { tier: "locked", amount: 15 * LAKH, earmarked: 0 },
      { tier: "illiquid", amount: 70 * LAKH, earmarked: 0 },
    ]);
    expect(l.tiers.reduce((t, x) => t + x.amount, 0)).toBe(l.total);
    expect(l.goldHaircut).toBe(true);
    expect(l.breakPenalty).toBe(false);
  });

  it("is empty with no assets", () => {
    expect(liquidityLadder([])).toEqual({
      total: 0,
      tiers: [],
      goldHaircut: false,
      breakPenalty: false,
    });
  });
});

describe("concentration", () => {
  const holdings = [
    h({ kind: "epf", value: 15 * LAKH, institution: "Acme" }),
    h({
      kind: "rsu",
      value: 10 * LAKH,
      institution: "acme",
      instrument: "us:ACME",
      name: "Acme RSU",
    }),
    h({
      kind: "usStock",
      value: 5 * LAKH,
      instrument: "us:ACME",
      name: "Acme ESPP sold",
    }),
    h({
      kind: "stock",
      value: 8 * LAKH,
      instrument: "nse:INFY",
      institution: "Zerodha",
      name: "Infosys",
    }),
    h({ kind: "bankAccount", value: 12 * LAKH, institution: "HDFC Bank" }),
    h({ kind: "realEstate", value: 50 * LAKH }),
  ];

  it("names the employer across every kind it backs", () => {
    const c = concentration(holdings);
    expect(c.total).toBe(100 * LAKH);
    expect(c.employer).toEqual({
      name: "Acme",
      amount: 25 * LAKH,
      bps: 2_500,
      kinds: ["epf", "rsu"],
    });
  });

  it("sums one issuer across accounts for the single stock", () => {
    expect(concentration(holdings).stock).toEqual({
      name: "Acme RSU",
      amount: 15 * LAKH,
      bps: 1_500,
    });
  });

  it("ranks institutions case-insensitively and reports the unnamed rest", () => {
    const c = concentration(holdings);
    expect(c.institutions.map((i) => [i.name, i.amount])).toEqual([
      ["Acme", 25 * LAKH],
      ["HDFC Bank", 12 * LAKH],
      ["Zerodha", 8 * LAKH],
    ]);
    expect(c.unnamed).toBe(55 * LAKH);
  });

  it("caps the list and copes with nothing", () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      h({
        kind: "bankAccount",
        value: (i + 1) * LAKH,
        institution: `Bank ${i}`,
      }),
    );
    expect(concentration(many).institutions).toHaveLength(MAX_INSTITUTIONS);
    expect(concentration([])).toEqual({
      total: 0,
      employer: null,
      stock: null,
      institutions: [],
      unnamed: 0,
    });
  });
});

import { describe, expect, it } from "vitest";
import type { ImportRow } from "@/domain/import/review";
import {
  cams,
  depository,
  folio,
  ISIN_A,
  ISIN_B,
  SHARE,
  universes,
} from "./cas-fixture";
import { camsRows, depositoryRows, instrumentOf } from "./drafts";

const drafts = (rows: ImportRow[]) =>
  rows.flatMap((r) => (r.status === "draft" ? [r.draft] : []));

describe("instrumentOf", () => {
  it("takes the first universe that lists the ISIN, else keeps the ISIN", () => {
    expect(instrumentOf(SHARE, universes, ["nse", "bse"])).toEqual({
      source: "nse",
      code: "TESTCO",
    });
    expect(instrumentOf("INE000B01014", universes, ["nse", "bse"])).toEqual({
      source: "bse",
      code: "500001",
    });
    expect(instrumentOf(ISIN_B, universes, ["amfi"])).toEqual({
      source: "amfi",
      code: ISIN_B,
    });
  });
});

describe("camsRows", () => {
  it("makes one mutual fund draft per folio with FIFO lots and legs", () => {
    const [d] = drafts(camsRows(cams([folio()]), universes));
    expect(d).toMatchObject({
      type: "asset",
      kind: "mutualFund",
      name: "Example Flexi Cap Fund - Direct Plan - Growth",
      value: 1950_00,
      asOf: "2026-11-28",
      owners: [{ name: "Test Investor", shareBps: 10_000 }],
      fields: {
        quantity: "15",
        instrument: { source: "amfi", code: "900001" },
        folio: "1234567/89",
        plan: "direct",
        institution: "Example Mutual Fund",
        lots: [
          { quantity: "5", cost: 500_00, acquired: "2025-01-10" },
          { quantity: "10", cost: 1200_00, acquired: "2025-06-10" },
        ],
      },
      defaulted: ["institution"],
    });
    expect(d.history?.legs).toEqual([
      {
        kind: "in",
        date: "2025-01-10",
        amount: 1000_00,
        description: "purchase",
      },
      { kind: "in", date: "2025-06-10", amount: 1200_00, description: "sip" },
      {
        kind: "out",
        date: "2026-02-10",
        amount: 650_00,
        description: "redemption",
      },
    ]);
  });

  it("writes no lots when the replay doesn't reach the closing units", () => {
    const [d] = drafts(
      camsRows(cams([folio({ closingUnits: "16" })]), universes),
    );
    expect(d.fields.lots).toBeUndefined();
    expect(d.history?.reconciled).toBe(false);
    expect(d.history?.legs).toHaveLength(3);
  });

  it("values an unknown ISIN from the statement and defaults an unnamed plan", () => {
    const [d] = drafts(
      camsRows(
        cams([folio({ isin: ISIN_B, scheme: "Example Bond Fund" })]),
        universes,
      ),
    );
    expect(d.fields).toMatchObject({
      instrument: { source: "amfi", code: ISIN_B },
      plan: "regular",
    });
    expect(d.value).toBe(1950_00);
    expect(d.defaulted).toEqual(["plan", "institution"]);
  });

  it("skips an emptied folio and can't map one without an ISIN or value", () => {
    const rows = camsRows(
      cams([
        folio({ closingUnits: "0.000" }),
        folio({ isin: null }),
        folio({ value: null }),
        folio({ closingUnits: "n/a" }),
      ]),
      universes,
    );
    expect(rows.map((r) => [r.row, r.status])).toEqual([
      [1, "skipped"],
      [2, "unmapped"],
      [3, "unmapped"],
      [4, "unmapped"],
    ]);
  });
});

describe("depositoryRows", () => {
  it("makes one draft per ISIN across accounts, then one per folio", () => {
    const rows = depositoryRows(depository(), universes);
    expect(rows.map((r) => r.status)).toEqual([
      "draft",
      "draft",
      "unmapped",
      "draft",
      "draft",
    ]);
    const [share, sgb, etf, fund] = drafts(rows);
    expect(share).toMatchObject({
      kind: "stock",
      value: 3000_00,
      asOf: "2026-11-30",
      fields: { quantity: "15", instrument: { source: "nse", code: "TESTCO" } },
    });
    expect(share.history).toBeUndefined();
    expect(sgb).toMatchObject({ kind: "bond", fields: { bondType: "sgb" } });
    expect(etf).toMatchObject({
      kind: "mutualFund",
      fields: {
        instrument: { source: "amfi", code: "900001" },
        plan: "regular",
      },
      defaulted: ["plan"],
    });
    expect(fund).toMatchObject({
      fields: { folio: "77/1", plan: "regular" },
      defaulted: [],
    });
  });

  it("can't map anything without a statement date", () => {
    const rows = depositoryRows(
      { ...depository(), statementDate: null },
      universes,
    );
    expect(rows.every((r) => r.status === "unmapped")).toBe(true);
  });
});

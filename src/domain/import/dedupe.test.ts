import { describe, expect, it } from "vitest";
import type { AssetData } from "@/domain/records/asset";
import { type StoredRecord, typeRecords } from "@/domain/records/typed";
import { readHoldings } from "@/parsers/interim/holdings";
import type { Workbook } from "@/parsers/xlsx";
import { type Existing, existingOf, fingerprint, planImport } from "./dedupe";
import { type Household, resolveDraft } from "./resolve";

const ME = "0a000000-0000-4000-8000-000000000001";
const ASHA = "0a000000-0000-4000-8000-000000000002";
const HOUSE = "0b000000-0000-4000-8000-000000000001";

const base = {
  owners: [{ memberId: ME, shareBps: 10_000 }],
  includeInNetWorth: true,
  tags: [],
  allocations: [],
  asOf: "2026-11-01",
};
const fund = (over: Partial<AssetData> = {}) =>
  ({
    ...base,
    kind: "mutualFund",
    name: "Parag Parikh Flexi Cap",
    value: 1_250_000_00,
    quantity: "1234.5",
    instrument: { source: "amfi", code: "122639" },
    plan: "direct",
    ...over,
  }) as AssetData;
const fd = (over: Partial<AssetData> = {}) =>
  ({
    ...base,
    kind: "fixedDeposit",
    name: "SBI FD",
    institution: "SBI",
    value: 5_00_000_00,
    issuer: "bank",
    payout: "cumulative",
    taxSaver: false,
    autoRenew: false,
    ...over,
  }) as AssetData;

const row = (data: AssetData, filled = ["value", "asOf"]) => ({
  type: "asset" as const,
  data,
  filled,
});
const old = (id: string, data: AssetData): Existing => ({
  id,
  type: "asset",
  data,
});

describe("fingerprint", () => {
  it("is kind + instrument for a priced holding, whatever its name", () => {
    expect(fingerprint(row(fund({ name: "PPFAS" })))).toBe(
      fingerprint(row(fund())),
    );
    const nse = (code: string) =>
      fingerprint(
        row(
          fund({ kind: "stock", instrument: { source: "nse", code } } as never),
        ),
      );
    expect(nse("infy")).toBe(nse(" INFY "));
  });

  it("is kind + name + institution otherwise, any case or spacing", () => {
    expect(fingerprint(row(fd({ name: "sbi  fd", institution: "sbi" })))).toBe(
      fingerprint(row(fd())),
    );
    expect(fingerprint(row(fd({ institution: "HDFC" })))).not.toBe(
      fingerprint(row(fd())),
    );
    expect(
      fingerprint(row(fd({ kind: "recurringDeposit" } as never))),
    ).not.toBe(fingerprint(row(fd())));
  });

  it("uses the counterparty when there is no institution", () => {
    const lent = (counterparty: string) =>
      fingerprint(
        row({
          ...base,
          kind: "moneyLent",
          name: "Loan",
          value: 1,
          counterparty,
        } as AssetData),
      );
    expect(lent("Ravi")).toBe(lent("ravi"));
    expect(lent("Ravi")).not.toBe(lent("Meera"));
  });
});

describe("planImport", () => {
  const stored = [old("r1", fund()), old("r2", fd())];

  it("creates what is new and skips what already says the same", () => {
    expect(
      planImport([row(fund()), row(fd({ institution: "HDFC" }))], stored),
    ).toEqual([
      { action: "skip", reason: "unchanged", id: "r1" },
      { action: "create" },
    ]);
  });

  it("updates only the filled-in keys, keeping owners, goals and defaults", () => {
    const app = fund({
      owners: [
        { memberId: ME, shareBps: 5_000 },
        { memberId: ASHA, shareBps: 5_000 },
      ],
      allocations: [{ goalId: HOUSE, mode: "percent", bps: 10_000 }],
      plan: "regular",
    });
    const plans = planImport(
      [
        row(
          fund({ value: 1_300_000_00, asOf: "2026-12-01", quantity: "1300" }),
          ["value", "asOf", "quantity"],
        ),
      ],
      [old("r1", app)],
    );
    expect(plans).toEqual([
      {
        action: "update",
        id: "r1",
        data: {
          ...app,
          value: 1_300_000_00,
          asOf: "2026-12-01",
          quantity: "1300",
        },
        issues: [],
      },
    ]);
  });

  it("never overwrites a newer value in the app", () => {
    expect(
      planImport([row(fund({ value: 1, asOf: "2026-10-01" }))], stored),
    ).toEqual([{ action: "skip", reason: "older", id: "r1" }]);
  });

  it("asks which record when several match", () => {
    expect(
      planImport([row(fd())], [...stored, old("r3", fd({ value: 9 }))]),
    ).toEqual([{ action: "ask", ids: ["r2", "r3"] }]);
  });

  it("skips a row repeating an earlier row of the same import", () => {
    expect(
      planImport(
        [row(fd({ institution: "ICICI" })), row(fd({ institution: "icici" }))],
        [],
      ),
    ).toEqual([
      { action: "create" },
      { action: "skip", reason: "repeat", row: 0 },
    ]);
  });

  it("gives the dry run's reasons for an update the schema refuses", () => {
    const [plan] = planImport(
      [row(fund({ quantity: "lots", asOf: "2026-12-01" }), ["quantity"])],
      stored,
    );
    expect(plan.action === "update" && plan.issues.length).toBe(1);
  });
});

describe("re-importing the interim spreadsheet", () => {
  const HEADER = [
    "Name",
    "Type",
    "Current value ₹",
    "As of",
    "Owners",
    "Units",
    "Source",
    "Code",
    "Who",
    "Goal",
  ];
  const workbook = (rows: string[][]): Workbook => ({
    date1904: false,
    sheets: [{ name: "Holdings", rows: [HEADER, ...rows] }],
  });
  const file = workbook([
    [
      "Parag Parikh Flexi Cap",
      "Mutual fund",
      "1250000",
      "2026-11-01",
      "",
      "1234.5",
      "AMFI",
      "122639",
      "",
      "House",
    ],
    [
      "Home loan",
      "Loan",
      "3500000",
      "2026-11-01",
      "Me 50; Asha 50",
      "",
      "",
      "",
      "",
      "",
    ],
    [
      "Lent to Ravi",
      "Money lent",
      "50000",
      "2026-11-01",
      "",
      "",
      "",
      "",
      "Ravi",
      "",
    ],
  ]);
  const household: Household = {
    me: ME,
    members: [
      { memberId: ME, name: "Prabhat" },
      { memberId: ASHA, name: "Asha" },
    ],
    goals: [{ id: HOUSE, name: "House" }],
  };

  /** Read, resolve and plan, then "write" every create into the store. */
  function importInto(store: StoredRecord[], wb: Workbook) {
    const resolved = readHoldings(wb, { today: "2026-12-06" }).flatMap((r) =>
      r.status === "draft" ? [resolveDraft(r.draft, household)] : [],
    );
    expect(resolved.every((r) => r.ready)).toBe(true);
    const plans = planImport(resolved, existingOf(typeRecords(store)));
    plans.forEach((p, i) => {
      if (p.action !== "create") return;
      store.push({
        id: `0c000000-0000-4000-8000-00000000000${store.length}`,
        type: resolved[i].type,
        schemaVersion: 1,
        data: resolved[i].data,
        modifiedAt: "2026-12-06T00:00:00Z",
        modifiedBy: ME,
      });
    });
    return plans;
  }

  it("creates every row once, and nothing the second time", () => {
    const store: StoredRecord[] = [];
    expect(importInto(store, file).map((p) => p.action)).toEqual([
      "create",
      "create",
      "create",
    ]);
    expect(store).toHaveLength(3);
    expect(importInto(store, file).map((p) => p.action)).toEqual([
      "skip",
      "skip",
      "skip",
    ]);
    expect(store).toHaveLength(3);
  });

  it("updates a holding whose value moved in a later copy of the file", () => {
    const store: StoredRecord[] = [];
    importInto(store, file);
    const later = workbook([
      [
        "Parag Parikh Flexi Cap",
        "Mutual fund",
        "1300000",
        "2026-12-01",
        "",
        "1300",
        "AMFI",
        "122639",
        "",
        "House",
      ],
    ]);
    const [plan] = importInto(store, later);
    expect(plan).toMatchObject({
      action: "update",
      id: store[0].id,
      issues: [],
    });
    expect(store).toHaveLength(3);
  });
});

describe("folios (ADR-0106)", () => {
  const inFolio = (folio: string) => fund({ folio } as Partial<AssetData>);

  it("tells two folios of one fund apart, ignoring spaces and case", () => {
    expect(fingerprint(row(inFolio("12 / 3a")))).toBe(
      fingerprint(row(inFolio("12/3A"))),
    );
    expect(fingerprint(row(inFolio("12/3")))).not.toBe(
      fingerprint(row(inFolio("99"))),
    );
    expect(fingerprint(row(inFolio("12/3")), { folio: false })).toBe(
      fingerprint(row(fund())),
    );
  });

  it("matches its own folio, else a record of the fund without one", () => {
    const filled = ["value", "asOf", "folio"];
    const existing = [old("a", inFolio("11")), old("b", fund())];
    expect(planImport([row(inFolio("11"), filled)], existing)[0]).toMatchObject(
      { action: "skip", reason: "unchanged", id: "a" },
    );
    expect(planImport([row(inFolio("22"), filled)], existing)[0]).toMatchObject(
      { action: "update", id: "b" },
    );
    expect(
      planImport([row(inFolio("22"), filled)], [old("a", inFolio("11"))])[0],
    ).toEqual({ action: "create" });
  });

  it("existingOf carries each record's legs", () => {
    const store: StoredRecord[] = [
      {
        id: "0c000000-0000-4000-8000-000000000001",
        type: "asset",
        schemaVersion: 1,
        data: fund(),
        modifiedAt: "2026-12-06T00:00:00Z",
        modifiedBy: ME,
      },
      {
        id: "0c000000-0000-4000-8000-000000000002",
        type: "transaction",
        schemaVersion: 1,
        data: {
          kind: "in",
          accountId: "0c000000-0000-4000-8000-000000000001",
          amount: 500_00,
          date: "2026-11-01",
        },
        modifiedAt: "2026-12-06T00:00:00Z",
        modifiedBy: ME,
      },
    ];
    expect(existingOf(typeRecords(store))[0].legs).toEqual([
      { kind: "in", date: "2026-11-01", amount: 500_00 },
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { type Household, type ImportDraft, resolveDraft } from "./resolve";

const ME = "0a000000-0000-4000-8000-000000000001";
const ASHA = "0a000000-0000-4000-8000-000000000002";
const RAVI = "0a000000-0000-4000-8000-000000000003";
const HOUSE = "0b000000-0000-4000-8000-000000000001";
const NEW_GOAL = "0b000000-0000-4000-8000-000000000009";

const household: Household = {
  me: ME,
  members: [
    { memberId: ME, name: "Prabhat" },
    { memberId: ASHA, name: "Asha  Rao" },
  ],
  goals: [{ id: HOUSE, name: "House down payment" }],
};

const fund = (over: Partial<ImportDraft> = {}): ImportDraft =>
  ({
    type: "asset",
    kind: "mutualFund",
    name: "Parag Parikh Flexi Cap",
    value: 1_250_000_00,
    asOf: "2026-11-01",
    owners: [{ name: "Me", shareBps: 10_000 }],
    fields: {
      quantity: "1234.5",
      instrument: { source: "amfi", code: "122639" },
      plan: "direct",
    },
    defaulted: ["plan"],
    missing: [],
    ...over,
  }) as ImportDraft;

describe("resolveDraft — owners", () => {
  it("reads Me as the importing member and matches names by case and spacing", () => {
    const r = resolveDraft(
      fund({
        owners: [
          { name: "me", shareBps: 5_000 },
          { name: "asha rao", shareBps: 5_000 },
        ],
      }),
      household,
    );
    expect(r.owners.map((o) => o.match)).toEqual([
      { status: "matched", id: ME },
      { status: "matched", id: ASHA },
    ]);
    expect(r.data.owners).toEqual([
      { memberId: ME, shareBps: 5_000 },
      { memberId: ASHA, shareBps: 5_000 },
    ]);
    expect(r.data).toMatchObject({
      includeInNetWorth: true,
      tags: [],
      allocations: [],
    });
    expect(r.issues).toEqual([]);
    expect(r.ready).toBe(true);
  });

  it("asks about a name that matches nobody, never guessing a near one", () => {
    const r = resolveDraft(
      fund({ owners: [{ name: "Asha", shareBps: 10_000 }] }),
      household,
    );
    expect(r.owners[0].match).toEqual({ status: "unknown" });
    expect(r.issues).toEqual([]); // the rest still passes the dry run
    expect(r.ready).toBe(false);
  });

  it("asks which member when two share a name", () => {
    const twins = {
      ...household,
      members: [...household.members, { memberId: RAVI, name: "ASHA RAO" }],
    };
    const r = resolveDraft(
      fund({ owners: [{ name: "Asha Rao", shareBps: 10_000 }] }),
      twins,
    );
    expect(r.owners[0].match).toEqual({
      status: "ambiguous",
      ids: [ASHA, RAVI],
    });
    expect(r.ready).toBe(false);
  });

  it("takes the review's answer, but only a member's id", () => {
    const draft = fund({ owners: [{ name: "Ash", shareBps: 10_000 }] });
    const ok = resolveDraft(draft, household, { owners: { ASH: ASHA } });
    expect(ok.owners[0].match).toEqual({ status: "matched", id: ASHA });
    expect(ok.ready).toBe(true);
    const stranger = resolveDraft(draft, household, { owners: { Ash: HOUSE } });
    expect(stranger.owners[0].match).toEqual({ status: "unknown" });
  });

  it("reports one member named twice as the schema's reason", () => {
    const r = resolveDraft(
      fund({
        owners: [
          { name: "Me", shareBps: 5_000 },
          { name: "Prabhat", shareBps: 5_000 },
        ],
      }),
      household,
    );
    expect(r.issues).toEqual(["owners: an owner is listed twice"]);
    expect(r.ready).toBe(false);
  });
});

describe("resolveDraft — goal", () => {
  it("earmarks all of the record to a goal matched by name", () => {
    const r = resolveDraft(fund({ goal: "house  DOWN payment" }), household);
    expect(r.goal?.match).toEqual({ status: "matched", id: HOUSE });
    expect(r.data.allocations).toEqual([
      { goalId: HOUSE, mode: "percent", bps: 10_000 },
    ]);
    expect(r.ready).toBe(true);
  });

  it("offers an unknown goal as new, then takes the new goal's id", () => {
    const draft = fund({ goal: "Car" });
    const r = resolveDraft(draft, household);
    expect(r.goal).toEqual({ name: "Car", match: { status: "unknown" } });
    expect(r.issues).toEqual([]);
    expect(r.ready).toBe(false);
    const made = resolveDraft(draft, household, { goals: { car: NEW_GOAL } });
    expect(made.data.allocations).toEqual([
      { goalId: NEW_GOAL, mode: "percent", bps: 10_000 },
    ]);
    expect(made.ready).toBe(true);
  });
});

describe("resolveDraft — dry run", () => {
  it("gives the schema's reason for a term policy carrying a value", () => {
    const r = resolveDraft(
      fund({
        kind: "insurance",
        name: "LIC term",
        fields: { policyType: "term", sumAssured: 1_00_00_000_00 },
        defaulted: [],
      }),
      household,
    );
    expect(r.issues).toEqual(["value: term cover is tracked at ₹0"]);
    expect(r.ready).toBe(false);
  });

  it("leaves a missing field to its own question, not a second reason", () => {
    const r = resolveDraft(
      fund({
        kind: "insurance",
        name: "LIC Jeevan Anand",
        fields: { policyType: "endowment" },
        defaulted: ["policyType"],
        missing: ["sumAssured"],
      }),
      household,
    );
    expect(r.issues).toEqual([]);
    expect(r.missing).toEqual(["sumAssured"]);
    expect(r.ready).toBe(false);
  });

  it("lists what the file filled in: never a defaulted choice", () => {
    const r = resolveDraft(fund({ notes: "SIP paused" }), household);
    expect(r.filled).toEqual([
      "value",
      "asOf",
      "quantity",
      "instrument",
      "notes",
    ]);
    expect(r.data.notes).toBe("SIP paused");
  });

  it("resolves a liability the same way", () => {
    const r = resolveDraft(
      {
        type: "liability",
        kind: "borrowing",
        name: "From Dad",
        value: 2_00_000_00,
        asOf: "2026-11-01",
        owners: [{ name: "Me", shareBps: 10_000 }],
        fields: { counterparty: "Dad" },
        defaulted: [],
        missing: [],
      },
      household,
    );
    expect(r.type).toBe("liability");
    expect(r.ready).toBe(true);
  });
});

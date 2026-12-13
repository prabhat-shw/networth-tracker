import { describe, expect, it } from "vitest";
import type { AssetData } from "@/domain/records/asset";
import { typeRecords } from "@/domain/records/typed";
import type { Existing } from "./dedupe";
import type { Household, ImportDraft } from "./resolve";
import {
  type Choices,
  householdOf,
  type ImportRow,
  legWritesOf,
  NO_CHOICES,
  review,
  writesOf,
} from "./review";

const ME = "0a000000-0000-4000-8000-000000000001";
const ASHA = "0a000000-0000-4000-8000-000000000002";
const ASHA2 = "0a000000-0000-4000-8000-000000000003";
const HOUSE = "0b000000-0000-4000-8000-000000000001";
const NEW_GOAL = "0b000000-0000-4000-8000-0000000000ff";

const household: Household = {
  me: ME,
  members: [{ memberId: ASHA, name: "Asha" }],
  goals: [{ id: HOUSE, name: "House" }],
};

let n = 1;
const bank = (over: Partial<ImportDraft> = {}): ImportRow => ({
  row: ++n,
  status: "draft",
  draft: {
    type: "asset",
    kind: "bankAccount",
    name: "SBI savings",
    value: 1_25_000_00,
    asOf: "2026-12-01",
    owners: [{ name: "Me", shareBps: 10_000 }],
    fields: { accountType: "savings" },
    defaulted: ["accountType"],
    missing: [],
    ...over,
  } as ImportDraft,
});

const go = (rows: ImportRow[], c: Partial<Choices> = {}, e: Existing[] = []) =>
  review(rows, household, e, { ...NO_CHOICES, ...c });
const draftState = (r: ReturnType<typeof go>, i: number) => {
  const s = r.rows[i];
  if (s.status !== "draft") throw new Error("not a draft");
  return s;
};

describe("review", () => {
  it("creates matched rows and carries unmapped and example rows through", () => {
    const rows: ImportRow[] = [
      { row: 2, status: "skipped", reasons: ["Example row"] },
      { row: 3, status: "unmapped", reasons: ["No type"] },
      bank(),
    ];
    const r = go(rows);
    expect(r.rows.slice(0, 2)).toEqual(rows.slice(0, 2));
    expect(draftState(r, 2)).toMatchObject({
      plan: { action: "create" },
      blockers: [],
      include: true,
    });
    expect(writesOf(r)).toEqual([
      {
        row: draftState(r, 2).row,
        type: "asset",
        data: draftState(r, 2).resolved.data,
      },
    ]);
  });

  it("asks once about an unknown owner and never writes the row unanswered", () => {
    const owners = [
      { name: "Me", shareBps: 5_000 },
      { name: "Ravi", shareBps: 5_000 },
    ];
    const rows = [bank({ owners }), bank({ name: "HDFC", owners })];
    const r = go(rows);
    expect(r.owners).toEqual([{ name: "Ravi", match: { status: "unknown" } }]);
    expect(draftState(r, 0).blockers).toEqual(['Who is "Ravi"?']);
    expect(writesOf(r)).toEqual([]);

    const answered = go(rows, { owners: { ravi: ASHA } });
    expect(writesOf(answered)).toHaveLength(2);
    expect(writesOf(answered)[0].data.owners[1].memberId).toBe(ASHA);
    // The question stays, so the answer can be changed.
    expect(answered.owners).toHaveLength(1);
  });

  it("offers an unknown goal as new, or lets the row go without it", () => {
    const rows = [
      bank({ goal: "Retirement" }),
      bank({ name: "B", goal: "house" }),
    ];
    const r = go(rows);
    expect(r.goals).toEqual([
      { name: "Retirement", match: { status: "unknown" } },
    ]);
    expect(r.newGoals).toEqual(["Retirement"]);
    expect(writesOf(r)).toHaveLength(2);
    expect(writesOf(r)[1].data.allocations[0].goalId).toBe(HOUSE);

    const created = review(rows, household, [], NO_CHOICES, {
      retirement: NEW_GOAL,
    });
    expect(writesOf(created)[0].data.allocations[0].goalId).toBe(NEW_GOAL);

    const none = go(rows, { goals: { Retirement: { kind: "none" } } });
    expect(none.newGoals).toEqual([]);
    expect(writesOf(none)[0].data.allocations).toEqual([]);
  });

  it("asks which goal for an ambiguous name", () => {
    const two = {
      ...household,
      goals: [...household.goals, { id: NEW_GOAL, name: "House" }],
    };
    const rows = [bank({ goal: "House" })];
    const r = review(rows, two, [], NO_CHOICES);
    expect(r.goals[0].match).toEqual({
      status: "ambiguous",
      ids: [HOUSE, NEW_GOAL],
    });
    expect(r.newGoals).toEqual([]);
    expect(writesOf(r)).toEqual([]);
    const picked = review(rows, two, [], {
      ...NO_CHOICES,
      goals: { house: { kind: "existing", id: NEW_GOAL } },
    });
    expect(writesOf(picked)[0].data.allocations[0].goalId).toBe(NEW_GOAL);
  });

  it("blocks a row with missing fields until the file supplies them", () => {
    const r = go([bank({ missing: ["maturityDate"] })]);
    expect(draftState(r, 0).include).toBe(false);
    expect(draftState(r, 0).blockers).toEqual([]);
    expect(draftState(r, 0).resolved.missing).toEqual(["maturityDate"]);
  });

  it("skips rows the user skips, and their repeats come back", () => {
    const a = bank();
    const b = bank();
    const r = go([a, b]);
    expect(draftState(r, 1).plan).toEqual({
      action: "skip",
      reason: "repeat",
      row: a.row,
    });
    const skipped = go([a, b], { skip: [a.row] });
    expect(draftState(skipped, 0)).toMatchObject({ include: false });
    expect(draftState(skipped, 0).plan).toBeUndefined();
    expect(draftState(skipped, 1).plan).toEqual({ action: "create" });
  });

  it("updates an existing record, and asks which when several match", () => {
    const stored = (id: string): Existing => ({
      id,
      type: "asset",
      data: {
        kind: "bankAccount",
        name: "SBI savings",
        value: 1_00_000_00,
        asOf: "2026-11-01",
        owners: [{ memberId: ASHA2, shareBps: 10_000 }],
        includeInNetWorth: true,
        tags: [],
        allocations: [],
        accountType: "current",
      } as AssetData,
    });
    const row = bank();
    const one = go([row], {}, [stored("r1")]);
    expect(writesOf(one)).toEqual([
      {
        row: expect.any(Number),
        type: "asset",
        id: "r1",
        data: expect.objectContaining({
          value: 1_25_000_00,
          // The parser only defaulted it: the app's choice stays.
          accountType: "current",
          owners: [{ memberId: ASHA2, shareBps: 10_000 }],
        }),
      },
    ]);

    const both = [stored("r1"), stored("r2")];
    const ask = go([row], {}, both);
    expect(draftState(ask, 0).plan).toEqual({
      action: "ask",
      ids: ["r1", "r2"],
    });
    expect(draftState(ask, 0).candidates).toEqual(["r1", "r2"]);
    expect(writesOf(ask)).toEqual([]);
    const picked = go([row], { pick: { [row.row]: "r2" } }, both);
    expect(writesOf(picked)[0].id).toBe("r2");
    expect(draftState(picked, 0).candidates).toEqual(["r1", "r2"]);
    const fresh = go([row], { pick: { [row.row]: "new" } }, both);
    expect(writesOf(fresh)[0].id).toBeUndefined();
  });
});

describe("householdOf", () => {
  it("takes member profile names and readable goal names", () => {
    const typed = typeRecords([
      {
        id: "p1",
        type: "member",
        schemaVersion: 1,
        data: { memberId: ASHA, name: "Asha" },
        modifiedAt: "2026-11-01T00:00:00.000Z",
        modifiedBy: ASHA,
      },
    ]);
    expect(householdOf(typed, ME)).toEqual({
      me: ME,
      members: [{ memberId: ME }, { memberId: ASHA, name: "Asha" }],
      goals: [],
    });
  });

  it("lists the importer and unnamed members with no profiles at all (#288)", () => {
    const typed = typeRecords([]);
    expect(householdOf(typed, ME, [ME, ASHA]).members).toEqual([
      { memberId: ME },
      { memberId: ASHA },
    ]);
  });

  it("lets an unnamed member be picked but never matched by name", () => {
    const unnamed: Household = { ...household, members: [{ memberId: ASHA }] };
    const row = bank({ owners: [{ name: "Asha", shareBps: 10_000 }] });
    const asked = review([row], unnamed, [], NO_CHOICES);
    expect(asked.owners).toEqual([
      { name: "Asha", match: { status: "unknown" } },
    ]);
    const answered = review([row], unnamed, [], {
      ...NO_CHOICES,
      owners: { Asha: ASHA },
    });
    expect(writesOf(answered)[0].data.owners).toEqual([
      { memberId: ASHA, shareBps: 10_000 },
    ]);
  });
});

describe("statement legs (ADR-0106)", () => {
  const leg = { kind: "in" as const, date: "2026-11-01", amount: 500_00 };
  const withLegs = (): ImportRow => {
    const r = bank();
    if (r.status !== "draft") throw new Error("draft");
    return {
      ...r,
      draft: {
        ...r.draft,
        history: { legs: [leg], reconciled: false, reasons: [], notes: [] },
      },
    };
  };

  it("adds every leg to a new record, none to a repeat or a skipped row", () => {
    const [a, b, c] = [withLegs(), withLegs(), withLegs()];
    const r = review([a, b, c], household, [], {
      ...NO_CHOICES,
      skip: [c.row],
    });
    expect(
      r.rows.map((s) => (s.status === "draft" ? s.legs.length : -1)),
    ).toEqual([1, 0, 0]);
    expect(legWritesOf(r)).toEqual([{ row: a.row, legs: [leg] }]);
  });

  it("adds a missing leg to an up-to-date record, never one it has", () => {
    const row = withLegs();
    const first = review([row], household, [], NO_CHOICES);
    const s = first.rows[0];
    if (s.status !== "draft") throw new Error("draft");
    const id = "0c000000-0000-4000-8000-000000000009";
    const stored = { id, type: "asset" as const, data: s.resolved.data };
    expect(
      legWritesOf(
        review([row], household, [{ ...stored, legs: [] }], NO_CHOICES),
      ),
    ).toEqual([{ row: row.row, id, legs: [leg] }]);
    expect(
      legWritesOf(
        review([row], household, [{ ...stored, legs: [leg] }], NO_CHOICES),
      ),
    ).toEqual([]);
  });
});

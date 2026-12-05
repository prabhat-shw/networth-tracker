import { describe, expect, it } from "vitest";
import { transferIssues } from "./contributions";
import type { TransactionData } from "./records/transaction";
import {
  accountHistory,
  counterpart,
  draftOf,
  type Leg,
  legsToDelete,
  planEntry,
} from "./transaction-entry";

const SBI = "1a000000-0000-4000-8000-000000000001";
const FD = "1a000000-0000-4000-8000-000000000002";
const PPF = "1a000000-0000-4000-8000-000000000003";

const leg = (id: string, data: Partial<TransactionData>): Leg => ({
  id,
  data: {
    kind: "in",
    accountId: SBI,
    amount: 1_000_00,
    date: "2026-11-01",
    ...data,
  },
});

const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};

describe("accountHistory", () => {
  it("lists only this account's legs, newest first, ties by id", () => {
    const legs = [
      leg("b", { date: "2026-10-01" }),
      leg("c", { date: "2026-11-05" }),
      leg("x", { accountId: FD, date: "2026-12-01" }),
      leg("a", { date: "2026-10-01" }),
    ];
    expect(accountHistory(legs, SBI).map((l) => l.id)).toEqual(["c", "a", "b"]);
  });
});

describe("planEntry", () => {
  it("writes one leg for money in or out", () => {
    const plan = planEntry(
      {
        kind: "out",
        accountId: SBI,
        amount: 500_00,
        date: "2026-12-01",
        description: "Rent",
      },
      {},
      ids(),
    );
    expect(plan).toEqual({
      ok: true,
      save: [
        {
          id: "id-1",
          data: {
            kind: "out",
            accountId: SBI,
            amount: 500_00,
            date: "2026-12-01",
            description: "Rent",
          },
        },
      ],
      remove: [],
    });
  });

  it("writes a transfer as two matching legs with one transferId", () => {
    const plan = planEntry(
      {
        kind: "transferOut",
        accountId: SBI,
        otherAccountId: FD,
        amount: 50_000_00,
        date: "2026-12-01",
      },
      {},
      ids(),
    );
    if (!plan.ok) throw new Error(plan.problem);
    expect(plan.save.map((l) => l.data)).toEqual([
      expect.objectContaining({
        kind: "out",
        accountId: SBI,
        transferId: "id-1",
      }),
      expect.objectContaining({
        kind: "in",
        accountId: FD,
        transferId: "id-1",
      }),
    ]);
    expect(plan.save.map((l) => l.id)).toEqual(["id-2", "id-3"]);
    expect(transferIssues(plan.save.map((l) => l.data))).toEqual([]);
  });

  it("edits a transfer in place: same ids, same transferId, notes kept", () => {
    const out = leg("o", {
      kind: "out",
      transferId: "t",
      notes: "keep me",
    });
    const into = leg("i", { kind: "in", accountId: FD, transferId: "t" });
    const draft = {
      ...draftOf(out, into),
      amount: 2_000_00,
      otherAccountId: PPF,
    };
    expect(draft.kind).toBe("transferOut");
    const plan = planEntry(draft, { leg: out, other: into }, ids());
    if (!plan.ok) throw new Error(plan.problem);
    expect(plan.save).toEqual([
      {
        id: "o",
        data: expect.objectContaining({
          kind: "out",
          transferId: "t",
          amount: 2_000_00,
          notes: "keep me",
        }),
      },
      {
        id: "i",
        data: expect.objectContaining({
          kind: "in",
          accountId: PPF,
          transferId: "t",
          amount: 2_000_00,
        }),
      },
    ]);
  });

  it("turning a transfer into a plain leg removes the other side", () => {
    const out = leg("o", { kind: "out", transferId: "t" });
    const into = leg("i", { kind: "in", accountId: FD, transferId: "t" });
    const plan = planEntry(
      { ...draftOf(out, into), kind: "out" },
      { leg: out, other: into },
      ids(),
    );
    expect(plan).toMatchObject({ ok: true, remove: ["i"] });
    if (plan.ok) expect(plan.save[0]?.data.transferId).toBeUndefined();
  });

  it("refuses a transfer with no other account, or to itself", () => {
    const base = { accountId: SBI, amount: 1, date: "2026-12-01" };
    expect(planEntry({ ...base, kind: "transferIn" }, {}, ids())).toEqual({
      ok: false,
      problem: "noOtherAccount",
    });
    expect(
      planEntry(
        { ...base, kind: "transferIn", otherAccountId: SBI },
        {},
        ids(),
      ),
    ).toEqual({ ok: false, problem: "sameAccount" });
  });
});

describe("counterpart and legsToDelete", () => {
  const out = leg("o", { kind: "out", transferId: "t" });
  const into = leg("i", { kind: "in", accountId: FD, transferId: "t" });
  const plain = leg("p", {});

  it("finds the other side of a transfer, and deletes both", () => {
    expect(counterpart([out, into, plain], out)).toBe(into);
    expect(legsToDelete([out, into, plain], into)).toEqual(["i", "o"]);
  });

  it("deletes a lone leg alone", () => {
    expect(counterpart([out, plain], out)).toBeUndefined();
    expect(legsToDelete([out, plain], plain)).toEqual(["p"]);
    expect(draftOf(into, undefined).kind).toBe("transferIn");
  });
});

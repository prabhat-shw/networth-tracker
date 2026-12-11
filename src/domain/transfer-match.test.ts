import { describe, expect, it } from "vitest";
import type { TransactionData } from "./records/transaction";
import type { Leg } from "./transaction-entry";
import { linkTransfer, suggestTransfers } from "./transfer-match";

const SBI = "sbi";
const HDFC = "hdfc";
const FUND = "fund";
const BANKS = new Set([SBI, HDFC]);

const leg = (id: string, data: Partial<TransactionData>): Leg => ({
  id,
  data: {
    kind: "out",
    accountId: SBI,
    amount: 5_000_00,
    date: "2026-11-10",
    ...data,
  },
});

const pairs = (legs: Leg[], banks = BANKS) =>
  suggestTransfers(legs, banks).map((s) => [s.out.id, s.in.id, s.days]);

describe("suggestTransfers", () => {
  it("pairs a bank out leg with a same-amount in leg on another account", () => {
    expect(
      pairs([leg("o", {}), leg("i", { kind: "in", accountId: FUND })]),
    ).toEqual([["o", "i", 0]]);
  });

  it("allows up to 3 days either way, not 4", () => {
    const out = leg("o", {});
    const into = (date: string) =>
      leg("i", { kind: "in", accountId: HDFC, date });
    expect(pairs([out, into("2026-11-13")])).toEqual([["o", "i", 3]]);
    expect(pairs([out, into("2026-11-07")])).toEqual([["o", "i", 3]]);
    expect(pairs([out, into("2026-11-14")])).toEqual([]);
    expect(pairs([out, into("2026-11-06")])).toEqual([]);
  });

  it("counts days across a month end", () => {
    expect(
      pairs([
        leg("o", { date: "2026-10-30" }),
        leg("i", { kind: "in", accountId: HDFC, date: "2026-11-02" }),
      ]),
    ).toEqual([["o", "i", 3]]);
  });

  it("needs the same amount, another account, and a bank out leg", () => {
    expect(
      pairs([
        leg("o", {}),
        leg("i", { kind: "in", accountId: HDFC, amount: 4_999_99 }),
      ]),
    ).toEqual([]);
    expect(pairs([leg("o", {}), leg("i", { kind: "in" })])).toEqual([]);
    expect(
      pairs([
        leg("o", { accountId: FUND }),
        leg("i", { kind: "in", accountId: SBI }),
      ]),
    ).toEqual([]);
    expect(pairs([leg("o", {}), leg("i", { accountId: HDFC })])).toEqual([]);
  });

  it("skips legs that are already linked", () => {
    expect(
      pairs([
        leg("o", { transferId: "t" }),
        leg("i", { kind: "in", accountId: HDFC }),
      ]),
    ).toEqual([]);
    expect(
      pairs([
        leg("o", {}),
        leg("i", { kind: "in", accountId: HDFC, transferId: "t" }),
      ]),
    ).toEqual([]);
  });

  it("uses each leg once, closest dates first", () => {
    expect(
      pairs([
        leg("o1", { date: "2026-11-10" }),
        leg("o2", { date: "2026-11-12" }),
        leg("i1", { kind: "in", accountId: HDFC, date: "2026-11-11" }),
        leg("i2", { kind: "in", accountId: FUND, date: "2026-11-12" }),
      ]),
    ).toEqual([
      ["o1", "i1", 1],
      ["o2", "i2", 0],
    ]);
  });

  it("breaks equal gaps by the earlier out leg, then the earlier in leg", () => {
    expect(
      pairs([
        leg("o2", { date: "2026-11-12" }),
        leg("o1", { date: "2026-11-10" }),
        leg("ib", { kind: "in", accountId: HDFC, date: "2026-11-11" }),
        leg("ia", { kind: "in", accountId: FUND, date: "2026-11-11" }),
      ]),
    ).toEqual([
      ["o1", "ia", 1],
      ["o2", "ib", 1],
    ]);
  });
});

describe("linkTransfer", () => {
  it("gives both legs one transferId and keeps everything else", () => {
    const [s] = suggestTransfers(
      [
        leg("o", { description: "NEFT to HDFC", notes: "rent pot" }),
        leg("i", { kind: "in", accountId: HDFC, date: "2026-11-11" }),
      ],
      BANKS,
    );
    expect(s && linkTransfer(s, "t1")).toEqual([
      {
        id: "o",
        data: {
          kind: "out",
          accountId: SBI,
          amount: 5_000_00,
          date: "2026-11-10",
          description: "NEFT to HDFC",
          notes: "rent pot",
          transferId: "t1",
        },
      },
      {
        id: "i",
        data: {
          kind: "in",
          accountId: HDFC,
          amount: 5_000_00,
          date: "2026-11-11",
          transferId: "t1",
        },
      },
    ]);
  });
});

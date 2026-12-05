import { describe, expect, it } from "vitest";
import type { Bucket } from "../records/catalogue";
import type { SnapshotData } from "../records/snapshot";
import type { TransactionData } from "../records/transaction";
import { benchmarkReturn } from "./benchmark";
import {
  bucketFlows,
  type LedgerAccount,
  shiftMonths,
  thisYear,
} from "./this-year";
import { xirr } from "./xirr";

const LAKH = 1_00_000_00;
const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const mine = [{ memberId: ASHA, shareBps: 10_000 }];
const SBI = "1a000000-0000-4000-8000-000000000001";
const MF = "1a000000-0000-4000-8000-000000000002";
const FLAT = "1a000000-0000-4000-8000-000000000003";
const T = "3a000000-0000-4000-8000-000000000001";

const accounts = new Map<string, LedgerAccount>([
  [SBI, { bucket: "cashBank", owners: mine }],
  [MF, { bucket: "investments", owners: mine }],
  [FLAT, { bucket: "property", owners: mine }],
]);

const snap = (
  date: string,
  buckets: Partial<Record<Bucket, number>>,
): SnapshotData => {
  const assets = Object.values(buckets).reduce((t, v) => t + (v ?? 0), 0);
  const totals = { assets, liabilities: 0, net: assets };
  return {
    date,
    household: totals,
    members: { [ASHA]: totals },
    formerMembers: { assets: 0, liabilities: 0, net: 0 },
    buckets,
    stale: false,
  };
};

const leg = (data: Partial<TransactionData>): TransactionData => ({
  kind: "in",
  accountId: MF,
  amount: LAKH,
  date: "2026-03-01",
  ...data,
});

const TODAY = "2026-12-05";
const open = snap("2025-12-05", { cashBank: 4 * LAKH, investments: 6 * LAKH });
const close = snap(TODAY, {
  cashBank: 4.5 * LAKH,
  investments: 7.3 * LAKH,
  property: 0.2 * LAKH,
});
const legs = [
  leg({ date: "2025-12-05", amount: 9 * LAKH }), // the opening day: before the window
  leg({}), // ₹1 L SIP into the fund
  leg({ accountId: FLAT, date: "2026-04-01", amount: 0.2 * LAKH }),
  leg({
    kind: "out",
    accountId: SBI,
    date: "2026-06-01",
    amount: 0.5 * LAKH,
    transferId: T,
  }),
  leg({ accountId: MF, date: "2026-06-01", amount: 0.5 * LAKH, transferId: T }),
];

describe("thisYear", () => {
  it("is too early with no history, or under two months of it", () => {
    expect(
      thisYear({ today: TODAY, series: [close], legs: [], accounts }),
    ).toEqual({ status: "tooEarly", readyOn: null });
    const recent = snap("2026-11-01", { cashBank: LAKH });
    expect(
      thisYear({ today: TODAY, series: [recent, close], legs: [], accounts }),
    ).toEqual({ status: "tooEarly", readyOn: "2027-01-01" });
  });

  it("bridges start + contributions + growth = end to the paisa", () => {
    const y = thisYear({ today: TODAY, series: [open, close], legs, accounts });
    if (y.status !== "ok") throw new Error(y.status);
    expect(y.from).toBe("2025-12-05");
    expect(y.to).toBe(TODAY);
    // Added: the SIP and the flat; the SBI → fund transfer is not new money.
    expect(y.bridge).toEqual({
      start: 10 * LAKH,
      added: 1.2 * LAKH,
      withdrawn: 0,
      growth: 0.8 * LAKH,
      end: 12 * LAKH,
    });
    const { start, added, withdrawn, growth, end } = y.bridge;
    expect(start + added - withdrawn + growth).toBe(end);
  });

  it("solves the portfolio and investments returns from their own flows", () => {
    const y = thisYear({ today: TODAY, series: [open, close], legs, accounts });
    if (y.status !== "ok") throw new Error(y.status);
    // Portfolio: the flat is out, and the transfer stays inside it.
    expect(y.returns.portfolio).toBe(
      xirr([
        { date: "2025-12-05", amount: -10 * LAKH },
        { date: "2026-03-01", amount: -LAKH },
        { date: TODAY, amount: 11.8 * LAKH },
      ]),
    );
    // Investments: the transfer in from SBI is money put in.
    expect(y.returns.investments).toBe(
      xirr([
        { date: "2025-12-05", amount: -6 * LAKH },
        { date: "2026-03-01", amount: -LAKH },
        { date: "2026-06-01", amount: -0.5 * LAKH },
        { date: TODAY, amount: 7.3 * LAKH },
      ]),
    );
  });

  it("benchmarks the portfolio's own opening value and flow dates against the index", () => {
    const pts: [string, string][] = [
      ["2025-12-05", "100"],
      ["2026-02-27", "104"],
      [TODAY, "110"],
    ];
    const y = thisYear({
      today: TODAY,
      series: [open, close],
      legs,
      accounts,
      benchmark: pts,
    });
    if (y.status !== "ok") throw new Error(y.status);
    // ₹10 L in at 100; the ₹1 L of 1 Mar (a Sunday) at the Friday close, 104.
    expect(y.returns.benchmark).toBe(
      benchmarkReturn(
        { date: "2025-12-05", value: 10 * LAKH },
        [{ date: "2026-03-01", amount: -LAKH }],
        TODAY,
        pts,
      ),
    );
    expect(y.returns.benchmark).not.toBeNull();
    // Without index history on the device, no benchmark.
    const bare = thisYear({
      today: TODAY,
      series: [open, close],
      legs,
      accounts,
    });
    expect(bare.status === "ok" && bare.returns.benchmark).toBeNull();
  });

  it("deflates at 8%: real gain, inflation and CAGR", () => {
    const y = thisYear({ today: TODAY, series: [open, close], legs, accounts });
    if (y.status !== "ok") throw new Error(y.status);
    // 365 days = one year; ₹12 L / 1.08 = ₹11,11,111.11 → 111111111 paise.
    expect(y.real).toEqual({
      nominalGain: 2 * LAKH,
      realGain: 111_111_111 - 10 * LAKH,
      inflation: 2 * LAKH - (111_111_111 - 10 * LAKH),
      inflationBps: 800,
      cagr: expect.closeTo(0.2, 12),
    });
  });
});

describe("bucketFlows", () => {
  it("skips a broken transfer and accounts not on this device", () => {
    const flows = bucketFlows(
      [
        leg({ transferId: T }), // its other side is missing
        leg({ accountId: "1a000000-0000-4000-8000-0000000000ff" }),
        leg({ kind: "out", amount: 0.3 * LAKH }),
      ],
      accounts,
      ["investments"],
      "2026-01-01",
      TODAY,
    );
    expect(flows).toEqual([{ date: "2026-03-01", amount: 0.3 * LAKH }]);
  });
});

describe("shiftMonths", () => {
  it("clamps to the month's end", () => {
    expect(shiftMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(shiftMonths("2026-11-30", 2)).toBe("2027-01-30");
  });
});

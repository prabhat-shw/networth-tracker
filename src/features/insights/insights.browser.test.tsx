// Insights "This year" (#199, UX.md §3.10): the three history cards and the empty state.
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import type { PlainRecord } from "@/crypto/record-codec";
import { istDate } from "@/domain/records/snapshot";
import type { KeySession } from "@/features/lock/key-session";
import { SyncProvider } from "@/features/sync/sync-provider";
import type { HouseholdSync } from "@/sync/household-sync";
import { Insights } from "./insights";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const NO_PRICES = {};
const LAKH = 1_00_000_00;
const SBI = "1a000000-0000-4000-8000-0000000000a0";

let n = 0;
const record = (
  type: string,
  data: unknown,
  id = `1a000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
): PlainRecord => ({
  id,
  version: 1,
  deleted: false,
  type,
  schemaVersion: 1,
  data,
  modifiedAt: "2026-10-30T00:00:00.000Z",
  modifiedBy: ASHA,
});

const daysAgo = (d: number) => istDate(new Date(Date.now() - d * 86_400_000));
const snapshot = (date: string, net: number) =>
  record("snapshot", {
    date,
    household: { assets: net, liabilities: 0, net },
    members: { [ASHA]: { assets: net, liabilities: 0, net } },
    formerMembers: { assets: 0, liabilities: 0, net: 0 },
    buckets: { cashBank: net },
    stale: false,
  });

const common = {
  owners: [{ memberId: ASHA, shareBps: 10_000 }],
  includeInNetWorth: true,
  tags: [],
  asOf: "2026-10-30",
  allocations: [],
};
const savings = record(
  "asset",
  {
    ...common,
    kind: "bankAccount",
    accountType: "savings",
    name: "SBI",
    value: 12 * LAKH,
  },
  SBI,
);
const ppf = record("asset", {
  ...common,
  kind: "ppf",
  name: "Asha's PPF",
  value: 3 * LAKH,
  // Saved today, so the accrued estimate equals its value (ADR-0113 §2).
  asOf: daysAgo(0),
});

const fake = (records: PlainRecord[]): HouseholdSync => ({
  householdId: "h",
  userId: ASHA,
  records: () => records,
  write: async () => ({}) as never,
  status: () => ({ state: "synced", lastSyncedAt: null, pending: false }),
  universes: () => NO_PRICES,
  sync: async () => ({}) as never,
  subscribe: () => () => {},
  stop() {},
});

/**
 * The benchmark route, stubbed: the whole series, or a 404 before any history exists. The
 * AMFI baseline (commission drag) is a 404 here; its card has its own test.
 */
const serveSeries = (points: [string, string][] | null) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/prices/universe/amfi/oldest")
        return new Response(null, { status: 404 });
      expect(url).toBe("/api/prices/benchmark");
      return points
        ? Response.json({ code: "NIFTY 50", points })
        : new Response(null, { status: 404 });
    }),
  );
afterEach(() => {
  vi.unstubAllGlobals();
});

const mount = (records: PlainRecord[]) =>
  render(
    <SyncProvider
      keys={{} as KeySession}
      userId={ASHA}
      start={() => fake(records)}
    >
      <Insights />
    </SyncProvider>,
  );

describe("Insights: this year", () => {
  it("bridges the year, solves XIRR and lists declared-rate accounts apart", async () => {
    // A year ago ₹10 L in SBI; ₹2 L saved into it since; today SBI ₹12 L + PPF ₹3 L.
    serveSeries([
      [daysAgo(300), "100"],
      [daysAgo(200), "105"],
      [daysAgo(0), "110"],
    ]);
    const screen = await mount([
      snapshot(daysAgo(300), 10 * LAKH),
      savings,
      ppf,
      record("transaction", {
        kind: "in",
        accountId: SBI,
        amount: 2 * LAKH,
        date: daysAgo(200),
      }),
    ]);
    const bridge = screen.getByRole("region", {
      name: "Contribution vs growth",
    });
    await expect.element(bridge.getByText("₹10,00,000")).toBeVisible();
    await expect.element(bridge.getByText("+₹2,00,000")).toBeVisible();
    // 15 L − 10 L − 2 L = 3 L of growth (the PPF counts as revaluation).
    await expect.element(bridge.getByText("+₹3,00,000")).toBeVisible();
    await expect.element(bridge.getByText("₹15,00,000")).toBeVisible();

    const returns = screen.getByRole("region", {
      name: "Money-weighted return (XIRR)",
    });
    await expect.element(returns.getByText(/% a year/).first()).toBeVisible();
    // The benchmark: the same ₹10 L and ₹2 L, on the same dates, in the Nifty 50.
    const bench = returns.getByRole("region", { name: "Benchmark" });
    await expect.element(bench.getByText(/^\d+\.\d% a year$/)).toBeVisible();
    await expect.element(bench.getByText(/excludes dividends/)).toBeVisible();
    await expect
      .element(
        returns
          .getByRole("region", { name: "Declared-rate accounts" })
          .getByText("Asha's PPF"),
      )
      .toBeVisible();

    const real = screen.getByRole("region", { name: "Nominal vs real" });
    await expect.element(real.getByText(/Of the ₹5,00,000 gain/)).toBeVisible();
    await expect.element(real.getByText(/8% inflation/)).toBeVisible();
    // Every "This year" card has an action (#227).
    await expect
      .element(bridge.getByRole("link", { name: "See it on the timeline" }))
      .toHaveAttribute("href", "/networth");
    await expect
      .element(returns.getByRole("link", { name: /money in and out/ }))
      .toHaveAttribute("href", "/accounts");
    expect(screen.container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it("indexes every card, and each chip lands on a card (#227)", async () => {
    serveSeries(null);
    const screen = await mount([snapshot(daysAgo(20), 10 * LAKH), savings]);
    const index = screen.getByRole("navigation", { name: "Jump to a card" });
    await expect.element(index.getByText("Liquidity")).toBeVisible();
    const chips = index.getByRole("link").elements();
    expect(chips).toHaveLength(10);
    for (const chip of chips) {
      const id = chip.getAttribute("href")?.slice(1) ?? "";
      expect(document.getElementById(id), id).toBeInstanceOf(HTMLElement);
    }
  });

  it("asks to come back later without two months of history", async () => {
    serveSeries(null);
    const screen = await mount([
      snapshot(daysAgo(20), 10 * LAKH),
      savings,
      ppf,
    ]);
    await expect
      .element(
        screen.getByText(/Come back once you've had a few check-ins/).first(),
      )
      .toBeVisible();
    // A snapshot-only card still shows: declared-rate accounts need no history.
    await expect
      .element(
        screen
          .getByRole("region", { name: "Declared-rate accounts" })
          .getByText("Asha's PPF"),
      )
      .toBeVisible();
    // So do the snapshot cards that need only today's shape (#200).
    const ladder = screen.getByRole("region", { name: "Liquidity ladder" });
    await expect.element(ladder.getByText("Reachable today")).toBeVisible();
    await expect
      .element(screen.getByRole("region", { name: "Concentration" }))
      .toBeVisible();
    expect(screen.container.textContent).not.toMatch(/NaN|Infinity/);
  });
});

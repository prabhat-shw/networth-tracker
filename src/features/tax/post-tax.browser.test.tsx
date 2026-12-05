// Post-tax net worth (#28): the toggle on Home and the Insights card, labelled an estimate.
import { afterEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import type { PlainRecord } from "@/crypto/record-codec";
import { estimateTax } from "@/domain/tax/capital-gains";
import { NetWorthHero, useNetWorth } from "@/features/home/net-worth";
import { useLensStore } from "@/features/lens/lens-store";
import type { KeySession } from "@/features/lock/key-session";
import { SyncProvider } from "@/features/sync/sync-provider";
import type { HouseholdSync } from "@/sync/household-sync";
import { PostTaxCard, usePostTaxStore } from "./post-tax";

const NO_PRICES = {};
const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const BALA = "0b000000-0000-4000-8000-0000000000b1";

let n = 0;
const record = (
  data: unknown,
  type = "asset",
  modifiedBy = ASHA,
): PlainRecord => ({
  id: `2b000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  version: 1,
  deleted: false,
  type,
  schemaVersion: 1,
  data,
  modifiedAt: "2026-12-01T00:00:00.000Z",
  modifiedBy,
});
const common = (memberId: string, name: string, value: number) => ({
  owners: [{ memberId, shareBps: 10_000 }],
  includeInNetWorth: true,
  tags: [],
  asOf: "2026-12-01",
  allocations: [],
  name,
  value,
});

// Asha's equity fund: ₹1L cost in Jan 2024, worth ₹4L → (3L − 1.25L) × 13% = ₹22,750.
// Bala: ₹3L savings and a share with no lots (₹50,000, no tax counted).
const FUND = {
  ...common(ASHA, "Flexi Cap Fund", 4_00_000_00),
  kind: "mutualFund",
  plan: "direct",
  quantity: "100",
  instrument: { source: "amfi", code: "119551" },
  lots: [{ quantity: "100", cost: 1_00_000_00, acquired: "2024-01-10" }],
};
const RECORDS = [
  record({ memberId: BALA, name: "Bala" }, "member", BALA),
  record(FUND),
  record({
    ...common(BALA, "Savings", 3_00_000_00),
    kind: "bankAccount",
    accountType: "savings",
  }),
  record({
    ...common(BALA, "Infosys", 50_000_00),
    kind: "stock",
    quantity: "25",
    instrument: { source: "nse", code: "INFY" },
  }),
];

const sync: HouseholdSync = {
  householdId: "h",
  userId: ASHA,
  records: () => RECORDS,
  write: async () => ({}) as never,
  status: () => ({ state: "synced", lastSyncedAt: null, pending: false }),
  universes: () => NO_PRICES,
  sync: async () => ({}) as never,
  subscribe: () => () => {},
  stop() {},
};

function Hero() {
  return <NetWorthHero summary={useNetWorth()} />;
}

const mount = () =>
  render(
    <SyncProvider keys={{} as KeySession} userId={ASHA} start={() => sync}>
      <Hero />
    </SyncProvider>,
  );

afterEach(() => {
  useLensStore.setState({ lens: "household" });
  usePostTaxStore.setState({ postTax: false });
});

describe("Post-tax net worth on Home", () => {
  it("starts pre-tax and takes the estimated tax off when switched", async () => {
    const screen = await mount();
    await expect.element(screen.getByText("₹7,50,000")).toBeVisible();
    const toggle = screen.getByRole("group", { name: "Before or after tax" });
    await toggle.getByRole("button", { name: "Post-tax (estimate)" }).click();
    await expect
      .element(screen.getByText("Household net worth, after tax"))
      .toBeVisible();
    await expect.element(screen.getByText("₹7,27,250")).toBeVisible();
    await expect
      .element(screen.getByText(/Estimated tax ₹22,750/))
      .toBeVisible();
    await expect.element(screen.getByText(/Not tax advice\./)).toBeVisible();
    await expect
      .element(screen.getByText(/1 holding has no tax lots/))
      .toBeVisible();
  });

  it("holds through a lens switch: each member's own tax", async () => {
    usePostTaxStore.setState({ postTax: true });
    const screen = await mount();
    const lens = screen.getByRole("group", { name: "Whose net worth" });
    await lens.getByRole("button", { name: "Bala" }).click();
    await expect
      .element(screen.getByText("Bala's net worth, after tax"))
      .toBeVisible();
    await expect.element(screen.getByText("₹3,50,000")).toBeVisible();
    await lens.getByRole("button", { name: "Me" }).click();
    await expect.element(screen.getByText("₹3,77,250")).toBeVisible();
  });
});

describe("PostTaxCard on Insights", () => {
  const estimate = estimateTax(
    [{ data: RECORDS[1]?.data as never, value: 4_00_000_00 }],
    "2026-12-06",
  );

  it("shows the household before tax, the tax by class, and the caveat", async () => {
    const screen = await render(
      <PostTaxCard estimate={estimate} net={7_50_000_00} />,
    );
    await expect.element(screen.getByText("₹7,50,000")).toBeVisible();
    await expect
      .element(screen.getByText(/Shares and equity funds, long-term/))
      .toBeVisible();
    await expect
      .element(screen.getByText(/12.5% over ₹1,25,000 a person/))
      .toBeVisible();
    await screen.getByRole("button", { name: "Post-tax (estimate)" }).click();
    await expect
      .element(screen.getByText("Household, after tax"))
      .toBeVisible();
    await expect.element(screen.getByText("₹7,27,250")).toBeVisible();
    await expect
      .element(screen.getByText(/under FY 2026-27 rules/))
      .toBeVisible();
  });

  it("asks for lots when none are entered", async () => {
    const screen = await render(
      <PostTaxCard estimate={estimateTax([], "2026-12-06")} net={0} />,
    );
    await expect.element(screen.getByText(/Add tax lots/)).toBeVisible();
  });
});

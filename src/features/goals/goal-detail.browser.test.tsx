// Goal detail (#195, UX.md §3.7): stats, funding, suitability, projection note, errors.
import "@/app/globals.css";
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import type { PlainRecord } from "@/crypto/record-codec";
import type { GoalProjection } from "@/domain/goals/projection";
import type { KeySession } from "@/features/lock/key-session";
import { SyncProvider } from "@/features/sync/sync-provider";
import type { HouseholdSync } from "@/sync/household-sync";
import { GoalDetail, projectionNote } from "./goal-detail";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const GOAL = "9a000000-0000-4000-8000-000000000001";
const mine = [{ memberId: ASHA, shareBps: 10_000 }];
// Stable: a fresh object per call re-renders forever.
const NO_PRICES = {};

let n = 0;
const record = (type: string, data: unknown, id?: string): PlainRecord => ({
  id: id ?? `1a000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  version: 1,
  deleted: false,
  type,
  schemaVersion: type === "goal" ? 2 : 1,
  data,
  modifiedAt: "2026-10-30T00:00:00.000Z",
  modifiedBy: ASHA,
});

const goal = (extra = {}) =>
  record(
    "goal",
    {
      kind: "education",
      name: "Ananya's Education",
      targetAmount: 50_00_000_00,
      targetDate: "2040-06-01",
      inflationBps: 1000,
      expectedReturnBps: 1000,
      priority: 1,
      owners: mine,
      monthlyContribution: 9_000_00,
      ...extra,
    },
    GOAL,
  );

// Matures after the goal's date: a suitability warning.
const fd = record("asset", {
  owners: mine,
  includeInNetWorth: true,
  tags: [],
  asOf: "2026-10-30",
  allocations: [{ goalId: GOAL, mode: "percent", bps: 4000 }],
  kind: "fixedDeposit",
  name: "SBI FD",
  value: 10_00_000_00,
  maturityDate: "2045-03-01",
  issuer: "bank",
  payout: "cumulative",
  taxSaver: false,
  autoRenew: false,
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

const mount = (records: PlainRecord[], id = GOAL) =>
  render(
    <SyncProvider
      keys={{} as KeySession}
      userId={ASHA}
      start={() => fake(records)}
    >
      <GoalDetail id={id} />
    </SyncProvider>,
  );

describe("projectionNote", () => {
  const p: GoalProjection = {
    months: 160,
    inflatedTarget: 1_90_00_000_00,
    progressBps: 300,
    shortfall: 1_85_00_000_00,
    projected: 56_60_000_00,
    requiredMonthlySip: 42_300_00,
    status: "offTrack",
  };

  it("says where the SIP lands, the gap, and the SIP that closes it (UX §3.7)", () => {
    expect(projectionNote(p, 9_000_00, "2040-06-01")).toBe(
      "At ₹9,000/mo you'll reach about ₹56.6 L by 2040, ₹1.33 Cr short of the ₹1.9 Cr target. Raising the SIP ₹42,300/mo closes the gap.",
    );
  });

  it("speaks to a goal with no SIP, and to one already on track", () => {
    expect(projectionNote(p, 0, "2040-06-01")).toMatch(
      /^With nothing added each month .* Investing ₹42,300\/mo closes the gap\.$/,
    );
    expect(
      projectionNote(
        { ...p, projected: 2_00_00_000_00, status: "onTrack" },
        9_000_00,
        "2040-06-01",
      ),
    ).toBe(
      "At ₹9,000/mo you'll reach about ₹2 Cr by 2040, at or above the ₹1.9 Cr target.",
    );
  });
});

describe("GoalDetail", () => {
  it("shows the stat row, funding, suitability and the projection note", async () => {
    const screen = await mount([goal(), fd]);
    await expect
      .element(screen.getByRole("heading", { name: "Ananya's Education" }))
      .toBeVisible();
    await expect.element(screen.getByText(/Off track/)).toBeVisible();
    for (const label of [
      "Shortfall",
      "Needs each month",
      "Target date",
      "Priority",
    ])
      await expect.element(screen.getByText(label)).toBeVisible();
    await expect.element(screen.getByText("Jun 2040")).toBeVisible();
    await expect
      .element(
        screen.getByText(
          /^At ₹9,000\/mo you'll reach about .* by 2040, .* short of the .* target\. Raising the SIP ₹[\d,]+\/mo closes the gap\.$/,
        ),
      )
      .toBeVisible();

    const funding = screen.getByRole("region", { name: "Funding" });
    await expect
      .element(funding.getByRole("link", { name: "SBI FD" }))
      .toHaveAttribute("href", "/accounts?bucket=deposits");
    await expect.element(funding.getByText("₹4,00,000")).toBeVisible();

    await expect
      .element(
        screen
          .getByRole("alert")
          .getByText(
            /SBI FD \(matures Mar 2045\) funds part of this goal, but your target date is Jun 2040\. Consider a more liquid instrument\./,
          ),
      )
      .toBeVisible();
  });

  it("says when nothing funds the goal yet", async () => {
    const screen = await mount([goal()]);
    await expect
      .element(screen.getByText(/Nothing funding this goal yet/))
      .toBeVisible();
    await expect
      .element(screen.getByRole("progressbar", { name: "Progress to target" }))
      .toHaveAttribute("aria-valuenow", "0");
  });

  it("shows an Alert instead of numbers once the date has passed", async () => {
    const screen = await mount([goal({ targetDate: "2020-01-01" }), fd]);
    await expect
      .element(screen.getByRole("alert").getByText(/target date has passed/))
      .toBeVisible();
    await expect.element(screen.getByText("Shortfall")).not.toBeInTheDocument();
    expect(screen.container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it("explains a goal that isn't here", async () => {
    const screen = await mount(
      [goal()],
      "9a000000-0000-4000-8000-0000000000ff",
    );
    await expect
      .element(screen.getByText(/This goal isn't here/))
      .toBeVisible();
  });

  it("puts funding in a side column on desktop", async () => {
    await page.viewport(1280, 800);
    const screen = await mount([goal(), fd]);
    const funding = screen.getByRole("region", { name: "Funding" });
    await expect.element(funding).toBeVisible();
    const main = screen.getByRole("heading", { name: "Ananya's Education" });
    const left = (l: typeof main) => l.element().getBoundingClientRect().left;
    expect(left(funding)).toBeGreaterThan(left(main) + 300);
  });
});

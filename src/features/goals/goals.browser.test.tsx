// Goals screen (#139): create, edit, delete; earmarked totals and the Unallocated card.
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import type { PlainRecord } from "@/crypto/record-codec";
import { istDate } from "@/domain/records/snapshot";
import type { KeySession } from "@/features/lock/key-session";
import { SyncProvider } from "@/features/sync/sync-provider";
import type { HouseholdSync } from "@/sync/household-sync";
import { Goals } from "./goals";

const NO_PRICES = {};

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const GOAL = "9a000000-0000-4000-8000-000000000001";

let n = 0;
const record = (
  type: string,
  data: unknown,
  extra: Partial<PlainRecord> = {},
): PlainRecord => ({
  id: `1a000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  version: 1,
  deleted: false,
  type,
  schemaVersion: 1,
  data,
  modifiedAt: "2026-10-30T00:00:00.000Z",
  modifiedBy: ASHA,
  ...extra,
});

const mine = [{ memberId: ASHA, shareBps: 10_000 }];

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
      ...extra,
    },
    { id: GOAL },
  );

// A 10L FD with 40% earmarked to the goal: 4L earmarked, 6L Unallocated.
const fd = record("asset", {
  owners: mine,
  includeInNetWorth: true,
  tags: [],
  asOf: "2026-10-30",
  allocations: [{ goalId: GOAL, mode: "percent", bps: 4000 }],
  kind: "fixedDeposit",
  name: "SBI FD",
  value: 10_00_000_00,
  issuer: "bank",
  payout: "cumulative",
  taxSaver: false,
  autoRenew: false,
});

function fakeSync(initial: PlainRecord[]) {
  let records = initial;
  let live = records;
  const listeners = new Set<() => void>();
  const sync: HouseholdSync = {
    householdId: "h",
    userId: ASHA,
    records: () => live,
    async write(id, type, data, deleted = false, schemaVersion = 1) {
      const r = record(type, data, { id, deleted, schemaVersion });
      records = [...records.filter((x) => x.id !== id), r];
      live = records.filter((x) => !x.deleted);
      for (const l of listeners) l();
      return r;
    },
    status: () => ({ state: "synced", lastSyncedAt: null, pending: false }),
    universes: () => NO_PRICES,
    sync: async () => ({}) as never,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    stop() {},
  };
  return { sync, all: () => records };
}

const mount = (sync: HouseholdSync) =>
  render(
    <SyncProvider keys={{} as KeySession} userId={ASHA} start={() => sync}>
      <Goals />
    </SyncProvider>,
  );

describe("Goals", () => {
  it("shows what accounts earmark to each goal and the Unallocated rest", async () => {
    const screen = await mount(fakeSync([goal(), fd]).sync);
    await expect
      // Against the inflated target, not today's ₹50,00,000.
      .element(screen.getByText(/^₹4,00,000 of ₹[\d,]+ \(2040\)$/))
      .toBeVisible();
    const rest = screen.getByRole("listitem", { name: "Unallocated" });
    await expect.element(rest.getByText("₹6,00,000")).toBeVisible();
    await expect
      .element(screen.getByText("₹4,00,000 earmarked of ₹10,00,000 net worth"))
      .toBeVisible();
  });

  it("takes a won chit's instalments left out of Unallocated, as Home does (#315)", async () => {
    // 7 of 20 paid today, prize in month 7: 13 × ₹5,000 = ₹65,000 still to pay.
    const chit = record("asset", {
      owners: mine,
      includeInNetWorth: true,
      tags: [],
      allocations: [],
      kind: "chitFund",
      name: "Chit",
      value: 35_000_00,
      asOf: istDate(new Date()),
      instalment: 5_000_00,
      monthsPaid: 7,
      monthsTotal: 20,
      prizeMonth: 7,
    });
    const screen = await mount(fakeSync([goal(), fd, chit]).sync);
    const rest = screen.getByRole("listitem", { name: "Unallocated" });
    await expect.element(rest.getByText("₹5,35,000")).toBeVisible();
    await expect
      .element(screen.getByText("₹4,00,000 earmarked of ₹9,35,000 net worth"))
      .toBeVisible();
  });

  it("shows status as icon and word, the meter, and needed vs current SIP", async () => {
    const screen = await mount(
      fakeSync([
        goal({ monthlyContribution: 9_000_00 }),
        fd,
        record("goal", {
          kind: "travel",
          name: "Weekend trip",
          targetAmount: 1_000_00,
          targetDate: "2040-01-01",
          inflationBps: 600,
          expectedReturnBps: 800,
          priority: 2,
          owners: mine,
        }),
        record("goal", {
          kind: "vehicle",
          name: "Old car",
          targetAmount: 1_00_000_00,
          targetDate: "2020-01-01",
          inflationBps: 600,
          expectedReturnBps: 800,
          priority: 3,
          owners: mine,
        }),
      ]).sync,
    );
    const cards = screen.getByRole("listitem");
    const college = cards.filter({ hasText: "Ananya's Education" });
    await expect.element(college.getByText(/Off track/)).toBeVisible();
    await expect
      .element(college.getByRole("progressbar", { name: "Progress to target" }))
      .toBeInTheDocument(); // No stylesheet here, so the bar has no height to be "visible".
    await expect
      .element(college.getByText(/^Needs ₹[\d,]+\/mo · has ₹9,000$/))
      .toBeVisible();
    await expect
      .element(college.getByRole("link", { name: "Details" }))
      .toHaveAttribute("href", `/goals/view?id=${GOAL}`);

    // Nothing earmarked, but a ₹1,000 target 13 years out needs only a small SIP.
    const trip = cards.filter({ hasText: "Weekend trip" });
    await expect.element(trip.getByText(/no SIP set$/)).toBeVisible();

    const car = cards.filter({ hasText: "Old car" });
    await expect
      .element(car.getByRole("alert").getByText(/target date has passed/))
      .toBeVisible();
    expect(screen.container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it("saves the current SIP from the form", async () => {
    const { sync, all } = fakeSync([goal(), fd]);
    const screen = await mount(sync);
    await screen.getByRole("button", { name: "Ananya's Education" }).click();
    const dialog = screen.getByRole("dialog");
    await dialog.getByLabelText(/Investing now/).fill("9,000");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect
      .poll(() => all().find((r) => r.id === GOAL)?.data)
      .toMatchObject({
        monthlyContribution: 9_000_00,
      });
  });

  it("saves an auto-tag rule from the form", async () => {
    const { sync, all } = fakeSync([goal(), fd]);
    const screen = await mount(sync);
    await screen.getByRole("button", { name: "Ananya's Education" }).click();
    const dialog = screen.getByRole("dialog");
    await dialog.getByText("Auto-tag rule (optional)").click();
    await dialog
      .getByRole("combobox", { name: "Add a kind to the rule" })
      .selectOptions("ppf");
    await dialog
      .getByRole("combobox", { name: "Add a kind to the rule" })
      .selectOptions("sukanyaSamriddhi");
    await dialog
      .getByRole("button", { name: "Remove PPF from the rule" })
      .click();
    await dialog
      .getByLabelText("Instrument codes (optional)")
      .fill("120503, 120503 infy");
    await dialog.getByLabelText("Rule share %").fill("50");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect
      .poll(() => all().find((r) => r.id === GOAL)?.data)
      .toMatchObject({
        autoTag: {
          kinds: ["sukanyaSamriddhi"],
          instrumentCodes: ["120503", "infy"],
          bps: 5000,
        },
      });
  });

  it("explains the empty state and still shows Unallocated when there is net worth", async () => {
    const screen = await mount(fakeSync([fd]).sync);
    await expect.element(screen.getByText(/No goals yet/)).toBeVisible();
    // The FD's claim points at a goal that doesn't exist: all of it is Unallocated.
    const rest = screen.getByRole("listitem", { name: "Unallocated" });
    await expect.element(rest.getByText("₹10,00,000")).toBeVisible();
  });

  it("hides Unallocated when there's nothing at all", async () => {
    const screen = await mount(fakeSync([]).sync);
    await expect.element(screen.getByText(/No goals yet/)).toBeVisible();
    await expect
      .element(screen.getByRole("listitem", { name: "Unallocated" }))
      .not.toBeInTheDocument();
  });

  it("creates a goal with the kind's inflation default", async () => {
    const { sync, all } = fakeSync([]);
    const screen = await mount(sync);
    await screen.getByRole("button", { name: "Add a goal" }).click();
    const dialog = screen.getByRole("dialog");
    await dialog.getByLabelText("Kind").selectOptions("education");
    await dialog.getByLabelText("Name").fill("College");
    await dialog.getByLabelText(/Target ₹/).fill("25,00,000");
    await dialog.getByLabelText("Target date").fill("2038-07-01");
    await dialog.getByRole("button", { name: "Save" }).click();

    await expect
      .element(screen.getByRole("button", { name: "College" }))
      .toBeVisible();
    const saved = all().find((r) => r.type === "goal");
    expect(saved?.data).toMatchObject({
      kind: "education",
      name: "College",
      targetAmount: 25_00_000_00,
      targetDate: "2038-07-01",
      inflationBps: 1000,
      priority: 3,
      owners: mine,
    });
  });

  it("can't save without a target", async () => {
    const screen = await mount(fakeSync([]).sync);
    await screen.getByRole("button", { name: "Add a goal" }).click();
    const dialog = screen.getByRole("dialog");
    await dialog.getByLabelText("Name").fill("Trip");
    await dialog.getByLabelText("Target date").fill("2028-01-01");
    await expect
      .element(dialog.getByRole("button", { name: "Save" }))
      .toBeDisabled();
  });

  it("edits a goal in place", async () => {
    const { sync, all } = fakeSync([goal(), fd]);
    const screen = await mount(sync);
    await screen.getByRole("button", { name: "Ananya's Education" }).click();
    const dialog = screen.getByRole("dialog");
    await dialog.getByLabelText("Name").fill("Ananya's College");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect
      .element(screen.getByRole("button", { name: "Ananya's College" }))
      .toBeVisible();
    expect(all().filter((r) => r.type === "goal")).toHaveLength(1);
    expect(all().find((r) => r.id === GOAL)?.data).toMatchObject({
      name: "Ananya's College",
      targetAmount: 50_00_000_00,
    });
  });

  it("deletes after confirming, and frees its earmark to Unallocated", async () => {
    const { sync, all } = fakeSync([goal(), fd]);
    const screen = await mount(sync);
    await screen.getByRole("button", { name: "Ananya's Education" }).click();
    const dialog = screen.getByRole("dialog");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await dialog
      .getByRole("button", { name: "Yes, delete for everyone" })
      .click();
    await expect
      .element(screen.getByRole("button", { name: "Ananya's Education" }))
      .not.toBeInTheDocument();
    expect(all().find((r) => r.id === GOAL)?.deleted).toBe(true);
    const rest = screen.getByRole("listitem", { name: "Unallocated" });
    await expect.element(rest.getByText("₹10,00,000")).toBeVisible();
  });
});

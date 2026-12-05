// Allocation editor, strip and bulk tagging (#196, UX.md §2.2).
import "@/app/globals.css";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import type { PlainRecord } from "@/crypto/record-codec";
import { Accounts } from "@/features/accounts/accounts";
import { GoalDetail } from "@/features/goals/goal-detail";
import type { KeySession } from "@/features/lock/key-session";
import { SyncProvider } from "@/features/sync/sync-provider";
import type { HouseholdSync } from "@/sync/household-sync";
import { BulkTag } from "./bulk-tag";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const RETIRE = "9a000000-0000-4000-8000-000000000001";
const RAINY = "9a000000-0000-4000-8000-000000000002";
const SBI = "1a000000-0000-4000-8000-000000000001";
const HDFC = "1a000000-0000-4000-8000-000000000002";
const mine = [{ memberId: ASHA, shareBps: 10_000 }];
const NO_PRICES = {};

const record = (id: string, type: string, data: unknown): PlainRecord => ({
  id,
  version: 1,
  deleted: false,
  type,
  schemaVersion: type === "goal" ? 2 : 1,
  data,
  modifiedAt: "2026-10-30T00:00:00.000Z",
  modifiedBy: ASHA,
});

const goal = (id: string, name: string) =>
  record(id, "goal", {
    kind: "custom",
    name,
    targetAmount: 50_00_000_00,
    targetDate: "2045-06-01",
    inflationBps: 600,
    expectedReturnBps: 1000,
    priority: 1,
    owners: mine,
  });

const fd = (id: string, name: string, value: number, allocations: unknown[]) =>
  record(id, "asset", {
    owners: mine,
    includeInNetWorth: true,
    tags: [],
    asOf: "2026-10-30",
    allocations,
    kind: "fixedDeposit",
    name,
    value,
    issuer: "bank",
    payout: "cumulative",
    taxSaver: false,
    autoRenew: false,
  });

const HOUSEHOLD = [
  goal(RETIRE, "Retirement"),
  goal(RAINY, "Emergency"),
  fd(SBI, "SBI FD", 2_00_000_00, [
    { goalId: RETIRE, mode: "percent", bps: 6000 },
  ]),
  fd(HDFC, "HDFC FD", 50_000_00, []),
];

interface Write {
  id: string;
  data: { allocations: unknown[] };
}

function fake(records: PlainRecord[]) {
  const writes: Write[] = [];
  const sync: HouseholdSync = {
    householdId: "h",
    userId: ASHA,
    records: () => records,
    write: async (id, _type, data) => {
      writes.push({ id, data: data as Write["data"] });
      return {} as never;
    },
    status: () => ({ state: "synced", lastSyncedAt: null, pending: false }),
    universes: () => NO_PRICES,
    sync: async () => ({}) as never,
    subscribe: () => () => {},
    stop() {},
  };
  return { sync, writes };
}

const mount = (sync: HouseholdSync, ui: React.ReactNode) =>
  render(
    <SyncProvider keys={{} as KeySession} userId={ASHA} start={() => sync}>
      {ui}
    </SyncProvider>,
  );

describe("allocation strip and editor", () => {
  it("edits percent and fixed rows, refuses an over-claim, and saves", async () => {
    const { sync, writes } = fake(HOUSEHOLD);
    const screen = await mount(sync, <Accounts />);
    await screen
      .getByRole("button", {
        name: "Allocation: 60% Retirement · 40% Unallocated",
      })
      .click();
    const dialog = screen.getByRole("dialog", { name: "Goal allocation" });
    await expect
      .element(dialog.getByRole("slider", { name: "Slider for Retirement" }))
      .toHaveValue("60");
    const chip = dialog.getByRole("status", { name: "Remainder" });
    await expect.element(chip).toHaveTextContent("Unallocated: 40% · ₹80,000");

    await dialog
      .getByRole("textbox", { name: "Percent for Retirement" })
      .fill("70");
    await expect.element(chip).toHaveTextContent("Unallocated: 30% · ₹60,000");

    await dialog
      .getByRole("combobox", { name: "Add goal tag" })
      .selectOptions("Emergency");
    await expect
      .element(dialog.getByRole("textbox", { name: "Percent for Emergency" }))
      .toHaveValue("30");
    await dialog
      .getByRole("textbox", { name: "Percent for Emergency" })
      .fill("31");
    await expect
      .element(dialog.getByText("Goals can't take more than 100%."))
      .toBeVisible();
    await expect
      .element(dialog.getByRole("button", { name: "Save" }))
      .toBeDisabled();

    // Fixed: 31% of ₹2 L is ₹62,000, which with 70% claims more than the FD is worth.
    await dialog.getByRole("checkbox").nth(1).click();
    const amount = dialog.getByRole("textbox", {
      name: "Amount for Emergency",
    });
    await expect.element(amount).toHaveValue("62000");
    await expect
      .element(dialog.getByText("Goals can't take more than this is worth."))
      .toBeVisible();
    await amount.fill("60000");
    await expect.element(chip).toHaveTextContent("Unallocated: 0%");
    await dialog.getByRole("button", { name: "Save" }).click();

    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]?.id).toBe(SBI);
    expect(writes[0]?.data.allocations).toEqual([
      { goalId: RETIRE, mode: "percent", bps: 7000 },
      { goalId: RAINY, mode: "fixed", amount: 60_000_00 },
    ]);
  });

  it("outlines the remainder in amber when this kind is tagged elsewhere", async () => {
    const { sync } = fake(HOUSEHOLD);
    const screen = await mount(sync, <Accounts />);
    await screen
      .getByRole("button", { name: "Allocation: 100% Unallocated" })
      .click();
    await expect
      .element(screen.getByRole("status", { name: "Remainder" }))
      .toHaveClass(/border-amber-500/);
  });

  it("opens pre-scoped from goal detail, the goal's row first", async () => {
    const both = fd(SBI, "SBI FD", 2_00_000_00, [
      { goalId: RAINY, mode: "percent", bps: 1000 },
      { goalId: RETIRE, mode: "percent", bps: 6000 },
    ]);
    const { sync } = fake([...HOUSEHOLD.slice(0, 2), both]);
    const screen = await mount(sync, <GoalDetail id={RETIRE} />);
    await screen
      .getByRole("button", { name: "Edit allocation for SBI FD" })
      .click();
    const dialog = screen.getByRole("dialog", { name: "Goal allocation" });
    await expect
      .element(dialog.getByRole("group").first())
      .toHaveAccessibleName("Retirement");
    await expect
      .element(screen.getByRole("link", { name: "Tag more accounts" }))
      .toHaveAttribute("href", `/accounts?untagged=1&goal=${RETIRE}`);
  });
});

describe("bulk tagging", () => {
  it("lists untagged money and tags all of it to the chosen goal", async () => {
    const { sync, writes } = fake(HOUSEHOLD);
    const screen = await mount(sync, <BulkTag />);
    await expect
      .element(
        screen
          .getByRole("listitem", { name: "SBI FD" })
          .getByText("₹80,000 untagged of ₹2,00,000"),
      )
      .toBeVisible();
    await screen
      .getByRole("combobox", { name: "Tag HDFC FD to…" })
      .selectOptions("Emergency");
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toEqual(
      expect.objectContaining({
        id: HDFC,
        data: expect.objectContaining({
          allocations: [{ goalId: RAINY, mode: "percent", bps: 10_000 }],
        }),
      }),
    );
  });

  it("offers the goal it came from as one tap, and pre-scopes the editor", async () => {
    const { sync, writes } = fake(HOUSEHOLD);
    const screen = await mount(sync, <BulkTag goalId={RAINY} />);
    const sbi = screen.getByRole("listitem", { name: "SBI FD" });
    await sbi.getByRole("button", { name: "Tag to Emergency" }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]?.data.allocations).toEqual([
      { goalId: RETIRE, mode: "percent", bps: 6000 },
      { goalId: RAINY, mode: "percent", bps: 4000 },
    ]);

    await screen
      .getByRole("button", { name: "Edit allocation for HDFC FD" })
      .click();
    await expect
      .element(screen.getByRole("textbox", { name: "Percent for Emergency" }))
      .toHaveValue("100");
  });

  it("applies goal rules to untagged accounts only after confirming", async () => {
    const ruled = {
      ...goal(RAINY, "Emergency"),
      data: {
        ...(goal(RAINY, "Emergency").data as object),
        autoTag: { kinds: ["fixedDeposit"], instrumentCodes: [], bps: 10_000 },
      },
    };
    const { sync, writes } = fake([
      ...HOUSEHOLD.slice(0, 1),
      ruled,
      ...HOUSEHOLD.slice(2),
    ]);
    const screen = await mount(sync, <BulkTag />);
    // SBI FD is partly tagged, so only HDFC FD is the rule's to tag.
    await screen
      .getByRole("button", { name: "Apply rules to 1 untagged account" })
      .click();
    await screen.getByRole("button", { name: "Cancel" }).click();
    expect(writes).toHaveLength(0);
    await screen
      .getByRole("button", { name: "Apply rules to 1 untagged account" })
      .click();
    await screen.getByRole("button", { name: "Yes, tag 1" }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toEqual(
      expect.objectContaining({
        id: HDFC,
        data: expect.objectContaining({
          allocations: [{ goalId: RAINY, mode: "percent", bps: 10_000 }],
        }),
      }),
    );
  });

  it("says when everything is tagged", async () => {
    const { sync } = fake([
      goal(RETIRE, "Retirement"),
      fd(HDFC, "HDFC FD", 50_000_00, [
        { goalId: RETIRE, mode: "percent", bps: 10_000 },
      ]),
    ]);
    const screen = await mount(sync, <BulkTag />);
    await expect
      .element(screen.getByText(/Everything is tagged to a goal/))
      .toBeVisible();
  });
});

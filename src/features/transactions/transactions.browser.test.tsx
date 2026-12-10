// Transaction entry (#198): money in/out and linked transfers from an account's row.
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import type { PlainRecord } from "@/crypto/record-codec";
import { Accounts } from "@/features/accounts/accounts";
import type { KeySession } from "@/features/lock/key-session";
import { SyncProvider } from "@/features/sync/sync-provider";
import type { HouseholdSync } from "@/sync/household-sync";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const SBI = "1a000000-0000-4000-8000-000000000001";
const HDFC = "1a000000-0000-4000-8000-000000000002";
const NO_PRICES = {};

const record = (
  id: string,
  type: string,
  data: unknown,
  extra: Partial<PlainRecord> = {},
): PlainRecord => ({
  id,
  version: 1,
  deleted: false,
  type,
  schemaVersion: 1,
  data,
  modifiedAt: "2026-10-30T00:00:00.000Z",
  modifiedBy: ASHA,
  ...extra,
});

const bank = (id: string, name: string) =>
  record(id, "asset", {
    owners: [{ memberId: ASHA, shareBps: 10_000 }],
    includeInNetWorth: true,
    tags: [],
    asOf: "2026-10-30",
    allocations: [],
    kind: "bankAccount",
    name,
    value: 1_00_000_00,
    accountType: "savings",
  });

const leg = (id: string, data: Record<string, unknown>) =>
  record(id, "transaction", {
    kind: "in",
    accountId: SBI,
    amount: 1_000_00,
    date: "2026-11-01",
    ...data,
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
      const r = record(id, type, data, { deleted, schemaVersion });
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
  const legs = () =>
    live.filter((r) => r.type === "transaction").map((r) => r.data as never);
  return { sync, legs, all: () => records };
}

const mount = (sync: HouseholdSync) =>
  render(
    <SyncProvider keys={{} as KeySession} userId={ASHA} start={() => sync}>
      <Accounts />
    </SyncProvider>,
  );

describe("transactions", () => {
  it("adds money in, then a transfer that writes two linked legs", async () => {
    const { sync, legs } = fakeSync([bank(SBI, "SBI"), bank(HDFC, "HDFC")]);
    const screen = await mount(sync);
    await screen.getByRole("button", { name: "Transactions for SBI" }).click();
    const sheet = screen.getByRole("dialog");
    await expect.element(sheet.getByText("No transactions yet.")).toBeVisible();

    await sheet.getByRole("button", { name: "Add transaction" }).click();
    await sheet.getByLabelText("Amount ₹").fill("5,000");
    await sheet.getByLabelText("Date").fill("2026-11-01");
    await sheet.getByLabelText("Description (optional)").fill("Salary");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => legs().length).toBe(1);
    expect(legs()[0]).toEqual({
      kind: "in",
      accountId: SBI,
      amount: 5_000_00,
      date: "2026-11-01",
      description: "Salary",
    });

    await sheet.getByRole("button", { name: "Add transaction" }).click();
    await sheet
      .getByLabelText("Type")
      .selectOptions("Transfer to another account");
    const save = sheet.getByRole("button", { name: "Save" });
    await sheet.getByLabelText("Amount ₹").fill("2000");
    await sheet.getByLabelText("Date").fill("2026-12-01");
    await expect.element(save).toBeDisabled();
    await sheet.getByLabelText("To account").selectOptions("HDFC");
    await save.click();
    await expect.poll(() => legs().length).toBe(3);
    const [out, into] = legs().slice(1) as {
      kind: string;
      accountId: string;
      transferId: string;
    }[];
    expect([out?.kind, out?.accountId, into?.kind, into?.accountId]).toEqual([
      "out",
      SBI,
      "in",
      HDFC,
    ]);
    expect(out?.transferId).toBeTruthy();
    expect(into?.transferId).toBe(out?.transferId);

    // Newest first.
    const rows = sheet.getByRole("listitem");
    await expect
      .element(rows.nth(0).getByText("Transfer to HDFC"))
      .toBeVisible();
    await expect.element(rows.nth(1).getByText("Salary")).toBeVisible();
    await expect.element(rows.nth(0).getByText("−₹2,000")).toBeVisible();
  });

  it("edits a transfer on both sides, and deletes both after confirming", async () => {
    const { sync, legs } = fakeSync([
      bank(SBI, "SBI"),
      bank(HDFC, "HDFC"),
      leg("2a000000-0000-4000-8000-000000000001", {
        kind: "out",
        transferId: "3a000000-0000-4000-8000-000000000001",
      }),
      leg("2a000000-0000-4000-8000-000000000002", {
        accountId: HDFC,
        transferId: "3a000000-0000-4000-8000-000000000001",
      }),
    ]);
    const screen = await mount(sync);
    await expect
      .element(screen.getByRole("button", { name: "Transactions for HDFC" }))
      .toHaveTextContent("1 transaction");
    await screen.getByRole("button", { name: "Transactions for HDFC" }).click();
    const sheet = screen.getByRole("dialog");
    await sheet
      .getByRole("button", { name: "Edit Transfer from SBI on 2026-11-01" })
      .click();
    await expect.element(sheet.getByLabelText("From account")).toHaveValue(SBI);
    await sheet.getByLabelText("Amount ₹").fill("1500");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect
      .poll(() => legs().map((l: { amount: number }) => l.amount))
      .toEqual([1_500_00, 1_500_00]);

    await sheet
      .getByRole("button", { name: "Edit Transfer from SBI on 2026-11-01" })
      .click();
    await sheet.getByRole("button", { name: "Delete" }).click();
    await sheet.getByRole("button", { name: "Yes, delete both sides" }).click();
    await expect.poll(() => legs().length).toBe(0);
  });

  it("records a sell: blocks overselling, previews FIFO lots, saves holding and leg", async () => {
    const FUND = "1a000000-0000-4000-8000-000000000003";
    const { sync, legs, all } = fakeSync([
      record(FUND, "asset", {
        owners: [{ memberId: ASHA, shareBps: 10_000 }],
        includeInNetWorth: true,
        tags: [],
        asOf: "2026-10-30",
        allocations: [],
        kind: "mutualFund",
        name: "Index fund",
        value: 1_20_000_00,
        quantity: "150",
        instrument: { source: "amfi", code: "120716" },
        plan: "direct",
        lots: [
          { quantity: "100", cost: 40_000_00, acquired: "2024-01-10" },
          { quantity: "50", cost: 30_000_00, acquired: "2026-06-01" },
        ],
      }),
    ]);
    const screen = await mount(sync);
    await screen
      .getByRole("button", { name: "Transactions for Index fund" })
      .click();
    const sheet = screen.getByRole("dialog");
    await sheet.getByRole("button", { name: "Record a sell" }).click();
    await expect.element(sheet.getByLabelText("Units sold")).toHaveFocus();
    const save = sheet.getByRole("button", { name: "Save sell" });

    await sheet.getByLabelText("Units sold").fill("151");
    await expect.element(sheet.getByText(/You hold 150 units/)).toBeVisible();
    await expect.element(save).toBeDisabled();

    await sheet.getByLabelText("Units sold").fill("120");
    await sheet.getByLabelText("Date").fill("2026-12-01");
    await sheet.getByLabelText("Proceeds ₹").fill("96,000");
    await expect.element(sheet.getByText(/Leaves 30 units/)).toBeVisible();
    await expect
      .element(sheet.getByText(/100 units bought 2024-01-10.*long term/))
      .toBeVisible();
    await expect
      .element(sheet.getByText(/20 units bought 2026-06-01.*short term/))
      .toBeVisible();
    await expect
      .element(sheet.getByText(/Estimated realised gain: ₹44,000/))
      .toBeVisible();
    await save.click();

    await expect.poll(() => legs().length).toBe(1);
    expect(legs()[0]).toEqual({
      kind: "out",
      accountId: FUND,
      amount: 96_000_00,
      date: "2026-12-01",
      description: "Sold 120 units",
    });
    const fund = all().find((r) => r.id === FUND)?.data as {
      quantity: string;
      value: number;
      lots: unknown[];
    };
    expect(fund.quantity).toBe("30");
    expect(fund.value).toBe(24_000_00);
    expect(fund.lots).toEqual([
      { quantity: "30", cost: 18_000_00, acquired: "2026-06-01" },
    ]);
    await expect
      .element(sheet.getByRole("button", { name: "Record a sell" }))
      .toHaveFocus();
  });

  it("shows a transfer whose other side is missing", async () => {
    const { sync } = fakeSync([
      bank(SBI, "SBI"),
      leg("2a000000-0000-4000-8000-000000000001", {
        kind: "out",
        transferId: "3a000000-0000-4000-8000-000000000001",
      }),
    ]);
    const screen = await mount(sync);
    await screen.getByRole("button", { name: "Transactions for SBI" }).click();
    await expect
      .element(screen.getByText("Transfer (other side missing)"))
      .toBeVisible();
  });
});

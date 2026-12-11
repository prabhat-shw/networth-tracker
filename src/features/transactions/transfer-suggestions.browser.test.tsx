// Transfer matcher (#268, ADR-0111): a suggested pair links only when the user says so.
import { describe, expect, it } from "vitest";
import type { PlainRecord } from "@/crypto/record-codec";
import { Accounts } from "@/features/accounts/accounts";
import { ASHA, fakeSync, mount } from "@/features/add/test-sync";

const SBI = "1a000000-0000-4000-8000-000000000001";
const HDFC = "1a000000-0000-4000-8000-000000000002";
const OUT = "2a000000-0000-4000-8000-000000000001";
const IN = "2a000000-0000-4000-8000-000000000002";

const record = (id: string, type: string, data: unknown): PlainRecord => ({
  id,
  version: 1,
  deleted: false,
  type,
  schemaVersion: 1,
  data,
  modifiedAt: "2026-10-30T00:00:00.000Z",
  modifiedBy: ASHA,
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
  record(id, "transaction", { amount: 5_000_00, ...data });

const legData = (saved: PlainRecord[], id: string) =>
  saved.find((r) => r.id === id)?.data as { transferId?: string } | undefined;

describe("transfer suggestions", () => {
  it("suggests a pair on both accounts and links it only on Link", async () => {
    const { sync, saved } = fakeSync([
      bank(SBI, "SBI"),
      bank(HDFC, "HDFC"),
      leg(OUT, { kind: "out", accountId: SBI, date: "2026-11-01" }),
      leg(IN, { kind: "in", accountId: HDFC, date: "2026-11-03" }),
    ]);
    const screen = await mount(sync, <Accounts />);
    await screen.getByRole("button", { name: "Transactions for HDFC" }).click();
    const sheet = screen.getByRole("dialog");
    const link = sheet.getByRole("button", {
      name: "Link ₹5,000 from SBI to HDFC as a transfer",
    });
    await expect.element(link).toBeVisible();
    await expect
      .element(sheet.getByText("Out 2026-11-01 · in 2026-11-03"))
      .toBeVisible();
    // Showing a suggestion writes nothing.
    expect(legData(saved(), OUT)?.transferId).toBeUndefined();

    await link.click();
    await expect.poll(() => legData(saved(), OUT)?.transferId).toBeTruthy();
    expect(legData(saved(), IN)?.transferId).toBe(
      legData(saved(), OUT)?.transferId,
    );
    await expect
      .element(sheet.getByRole("region", { name: "Possible transfers" }))
      .not.toBeInTheDocument();
    await expect.element(sheet.getByText("Transfer from SBI")).toBeVisible();
  });

  it("suggests nothing for a different amount", async () => {
    const { sync } = fakeSync([
      bank(SBI, "SBI"),
      bank(HDFC, "HDFC"),
      leg(OUT, { kind: "out", accountId: SBI, date: "2026-11-01" }),
      leg(IN, {
        kind: "in",
        accountId: HDFC,
        date: "2026-11-01",
        amount: 4_000_00,
      }),
    ]);
    const screen = await mount(sync, <Accounts />);
    await screen.getByRole("button", { name: "Transactions for SBI" }).click();
    const sheet = screen.getByRole("dialog");
    await expect.element(sheet.getByText("Money out")).toBeVisible();
    await expect
      .element(sheet.getByRole("region", { name: "Possible transfers" }))
      .not.toBeInTheDocument();
  });
});

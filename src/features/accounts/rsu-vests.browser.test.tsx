// "Record N vested" (#312, ADR-0119): confirm writes one lot per vest; cancel writes nothing.
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import type { PlainRecord } from "@/crypto/record-codec";
import type { Universe, Universes } from "@/domain/prices/universe";
import { Accounts } from "@/features/accounts/accounts";
import type { KeySession } from "@/features/lock/key-session";
import { SyncProvider } from "@/features/sync/sync-provider";
import type { HouseholdSync } from "@/sync/household-sync";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const ID = "1a000000-0000-4000-8000-000000000312";

// Fully vested long ago, so the real clock can't move it: 5 + 5 units, yearly.
const grant = (extra: object = {}): PlainRecord => ({
  id: ID,
  version: 1,
  deleted: false,
  type: "asset",
  schemaVersion: 1,
  data: {
    owners: [{ memberId: ASHA, shareBps: 10_000 }],
    includeInNetWorth: true,
    tags: [],
    asOf: "2020-01-15",
    allocations: [],
    value: 0,
    kind: "rsu",
    name: "Employer RSU",
    plan: "rsu",
    quantity: "0",
    unvested: "10",
    instrument: { source: "us", code: "GOOG" },
    vestingStart: "2020-01-15",
    schedule: "yearly",
    granted: "10",
    vestMonths: 24,
    ...extra,
  },
  modifiedAt: "2020-01-15T00:00:00.000Z",
  modifiedBy: ASHA,
});

const file = (
  kind: Universe["kind"],
  currency: string,
  prices: Record<string, string>,
): Universe => ({
  kind,
  date: "2026-12-11",
  fetchedAt: new Date().toISOString(),
  source: "fixture",
  currency,
  prices,
});

// Stable across renders: a fresh object each call would loop the provider.
const UNIVERSES: Universes = {
  us: file("us", "USD", { GOOG: "170.25" }),
  fx: file("fx", "INR", { USD: "84.5" }),
};

type Write = { id: string; data: unknown };

const mount = async (record: PlainRecord) => {
  const writes: Write[] = [];
  // Stable, like the universes: a fresh array on each call would loop the store.
  const records = [record];
  const sync: HouseholdSync = {
    householdId: "h",
    userId: ASHA,
    records: () => records,
    write: async (id: string, _type: string, data: unknown) => {
      writes.push({ id, data });
      return {} as never;
    },
    status: () => ({ state: "synced", lastSyncedAt: null, pending: false }),
    universes: () => UNIVERSES,
    sync: async () => ({}) as never,
    subscribe: () => () => {},
    stop() {},
  } as HouseholdSync;
  const screen = await render(
    <SyncProvider keys={{} as KeySession} userId={ASHA} start={() => sync}>
      <Accounts />
    </SyncProvider>,
  );
  return { screen, writes };
};

describe("Record N vested", () => {
  it("writes one lot per vest date at the typed cost on confirm", async () => {
    const { screen, writes } = await mount(grant());
    await screen.getByRole("button", { name: "Record 10 vested" }).click();
    // Prefilled with the latest price: $170.25 × ₹84.5 = ₹14,386.13.
    const first = screen.getByLabelText("Cost per unit on 15 Jan 2021");
    await expect.element(first).toHaveValue("14386.13");
    await first.fill("12000");
    await screen.getByRole("button", { name: "Record", exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].id).toBe(ID);
    expect(writes[0].data).toMatchObject({
      quantity: "10",
      unvested: "0",
      lots: [
        { quantity: "5", cost: 60_000_00, acquired: "2021-01-15" },
        { quantity: "5", cost: 71_930_65, acquired: "2022-01-15" },
      ],
    });
  });

  it("writes nothing on cancel", async () => {
    const { screen, writes } = await mount(grant());
    await screen.getByRole("button", { name: "Record 10 vested" }).click();
    await screen.getByRole("button", { name: "Cancel" }).click();
    await expect
      .element(screen.getByLabelText("Cost per unit on 15 Jan 2021"))
      .not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });

  it("offers nothing once the lots hold every vested unit", async () => {
    const { screen } = await mount(
      grant({
        quantity: "10",
        unvested: "0",
        lots: [
          { quantity: "5", cost: 1, acquired: "2021-01-15" },
          { quantity: "5", cost: 1, acquired: "2022-01-15" },
        ],
      }),
    );
    await expect.element(screen.getByText(/Employer RSU/)).toBeVisible();
    expect(screen.getByText(/vested$/).elements()).toHaveLength(0);
  });
});

// Settings → Signed-in devices (ADR-0128) in a real browser: signing another device out, and
// signing out here through the gate, which must leave no device key and no records behind.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "vitest-browser-react";
import { createHousehold } from "@/crypto/household";
import type { IdentityVault } from "@/crypto/vault";
import {
  addRecoveryKitFromDevice,
  createDeviceIdentity,
  type DeviceSlotStore,
} from "@/crypto/vault-device";
import { toBase64url } from "@/crypto/wire";
import { localStore } from "@/db/local-store";
import { AppGateView } from "@/features/auth/app-gate";
import { deviceSlotStore } from "@/features/lock/device-store";
import { createKeySession } from "@/features/lock/key-session";
import { Devices } from "./devices";
import { SecurityContext, type SecuritySource } from "./security-settings";
import type { SessionsApi, SignedInDevice } from "./sessions-client";

const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1";
const device = (over: Partial<SignedInDevice>): SignedInDevice => ({
  id: "here",
  userAgent: WINDOWS,
  signedInAt: "2026-12-01T10:00:00.000Z",
  lastSeenAt: "2026-12-14T10:00:00.000Z",
  current: true,
  ...over,
});
const fakeApi = (): SessionsApi => ({
  list: vi.fn(async () => [
    device({}),
    device({ id: "phone", userAgent: IPHONE, current: false }),
  ]),
  end: vi.fn(async () => {}),
});

async function kitVault() {
  const made = await createDeviceIdentity();
  const { vault } = await addRecoveryKitFromDevice(made.vault, made.device);
  return { ...made, vault };
}
const show = (vault: IdentityVault, api: SessionsApi, signOut = vi.fn()) =>
  render(
    <SecurityContext value={{ vault, signOut } as unknown as SecuritySource}>
      <Devices api={api} />
    </SecurityContext>,
  );

/** Test files share one IndexedDB, and some of these tests end with the data kept. */
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanup();
  for (const clear of cleanups.splice(0)) await clear();
});

describe("Signed-in devices", () => {
  it("signs another device out after a confirm, and says when it couldn't", async () => {
    const api = fakeApi();
    vi.mocked(api.end).mockRejectedValueOnce(new Error("offline"));
    const screen = await show((await kitVault()).vault, api);
    await expect.element(screen.getByText("This device")).toBeVisible();
    const button = screen.getByRole("button", {
      name: "Sign out Safari on iPhone",
    });
    await button.click();
    expect(api.end).not.toHaveBeenCalled();
    await expect
      .element(screen.getByText(/can't erase what it already downloaded/))
      .toBeVisible();
    const yes = screen.getByRole("button", { name: "Yes, sign out" });
    await yes.click();
    await expect.element(screen.getByText(/Couldn't sign out/)).toBeVisible();
    await expect.element(button).toBeInTheDocument();
    await yes.click();
    await expect.element(button).not.toBeInTheDocument();
    expect(api.end).toHaveBeenLastCalledWith("phone");
  });

  it("won't sign out here while this device's key is the only way back in", async () => {
    const { vault } = await createDeviceIdentity();
    const screen = await show(vault, fakeApi());
    await expect
      .element(screen.getByText("Add a way back in first"))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Sign out this device" }))
      .not.toBeInTheDocument();
  });
});

describe("signing out here", () => {
  async function gate(endSession: () => Promise<void>, broken = false) {
    const { vault, device: slot, identity } = await kitVault();
    const { household, selfWrap } = await createHousehold(identity);
    const userId = crypto.randomUUID();
    const real = deviceSlotStore(userId);
    await real.save(slot);
    const store: DeviceSlotStore = broken
      ? { ...real, clear: () => Promise.reject(new Error("blocked")) }
      : real;
    const records = localStore(household.householdId);
    cleanups.push(
      () => real.clear(),
      () => records.clear(),
    );
    await records.putEnvelopes([
      {
        id: crypto.randomUUID(),
        version: 1,
        seq: 1,
        deleted: false,
        ciphertext: new Uint8Array(8),
      },
    ]);
    const keys = createKeySession();
    const refetch = vi.fn();
    const screen = await render(
      <AppGateView
        session={{
          pending: false,
          userId,
          email: "asha@example.com",
          refetch,
        }}
        loadVault={async () => vault}
        devices={() => store}
        keys={keys}
        householdApi={{
          myHouseholds: async () => ({
            households: [{ id: household.householdId }],
            invites: [],
          }),
          myWrap: async () => toBase64url(selfWrap),
          decline: async () => {},
        }}
        endSession={endSession}
      >
        <Devices api={fakeApi()} />
      </AppGateView>,
    );
    await screen.getByRole("button", { name: "Sign out this device" }).click();
    await screen.getByRole("button", { name: "Yes, sign out" }).click();
    return { screen, real, records, keys, refetch };
  }

  it("deletes the device key and the records, and stays locked", async () => {
    const g = await gate(async () => {});
    await vi.waitFor(() => expect(g.refetch).toHaveBeenCalled());
    expect(await g.real.load()).toBeNull();
    expect(await g.records.envelopes()).toEqual([]);
    // With the slot still in state the gate would reopen it by itself.
    await new Promise((r) => setTimeout(r, 300));
    expect(g.keys.state().status).toBe("locked");
    expect(g.keys.identity()).toBeNull();
  });

  it("deletes nothing when the server can't be reached", async () => {
    const g = await gate(() => Promise.reject(new Error("offline")));
    await expect.element(g.screen.getByText(/Couldn't sign out/)).toBeVisible();
    expect(await g.real.load()).not.toBeNull();
    expect(await g.records.envelopes()).toHaveLength(1);
    expect(g.keys.state().status).toBe("unlocked");
  });

  it("says so when the browser won't delete its copy", async () => {
    const g = await gate(async () => {}, true);
    await expect
      .element(g.screen.getByText(/Clear this site's data/))
      .toBeVisible();
    expect(g.refetch).not.toHaveBeenCalled();
  });
});

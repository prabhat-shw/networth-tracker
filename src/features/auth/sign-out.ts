/**
 * Signing out of this browser (ADR-0128): the session ends on the server, then the device key
 * and the household's records go from IndexedDB, then the keys from memory, then the app's
 * offline copies (ADR-0131) and the device copy of the server's answers (ADR-0132).
 */
import type { DeviceSlotStore } from "@/crypto/vault-device";
import { localStore } from "@/db/local-store";
import type { KeySession } from "@/features/lock/key-session";
import { forgetKept } from "@/features/offline/kept";
import { LeftBehindError } from "@/features/settings/devices";
import { clearAppCaches } from "@/features/version/service-worker";

/**
 * `onForgotten` runs once the device key is gone. It must take effect before it returns: a locked
 * gate that still knew the key would open again by itself.
 */
export async function signOutHere(
  endSession: () => Promise<void>,
  store: DeviceSlotStore,
  keys: KeySession,
  onForgotten: () => void,
): Promise<void> {
  const id = keys.householdKey()?.householdId;
  const forget = async () => {
    await store.clear();
    if (id) await localStore(id).clear();
  };
  // Offline this throws, and nothing is deleted.
  await endSession();
  try {
    await forget();
  } catch {
    throw new LeftBehindError();
  }
  onForgotten();
  keys.lock();
  // Once more: a sync running until the lock may have saved a record.
  await forget().catch(() => {});
  await clearAppCaches().catch(() => {});
  await forgetKept().catch(() => {});
}

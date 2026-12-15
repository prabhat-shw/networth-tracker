"use client";

import { useContext, useEffect, useState } from "react";
import { hasRecoveryMethod, vaultSlots } from "@/crypto/wire";
import { deviceName } from "@/domain/device-name";
import { useInlinePanel } from "@/features/dialog/use-inline-panel";
import { useSyncStatus } from "@/features/sync/sync-provider";
import { primary } from "./reauth";
import { SecurityContext } from "./security-settings";
import {
  httpSessionsApi,
  type SessionsApi,
  type SignedInDevice,
} from "./sessions-client";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/**
 * Settings → Signed-in devices (UX.md §3.9, ADR-0128): who is signed in, and signing one out.
 * Signing out here also deletes what this browser holds, so it is refused while this device's
 * key is the only way back in.
 */
export function Devices({ api = httpSessionsApi }: { api?: SessionsApi }) {
  const source = useContext(SecurityContext);
  const { pending } = useSyncStatus();
  const [devices, setDevices] = useState<SignedInDevice[] | null>(null);
  const [asking, setAsking] = useState<SignedInDevice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.list().then(
      (list) => live && setDevices(list),
      () => live && setError("Couldn't load your devices."),
    );
    return () => {
      live = false;
    };
  }, [api]);

  if (!source) return null;
  const protectedVault = hasRecoveryMethod(vaultSlots(source.vault));

  async function signOut(device: SignedInDevice) {
    setBusy(true);
    setError(null);
    try {
      if (device.current) await source?.signOut();
      else {
        await api.end(device.id);
        setDevices((all) => all?.filter((d) => d.id !== device.id) ?? null);
      }
      setAsking(null);
    } catch (e) {
      setError(
        e instanceof LeftBehindError
          ? e.message
          : "Couldn't sign out. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="devices-heading"
      className="flex w-full flex-col gap-3 text-sm"
    >
      <h2 id="devices-heading" className="text-lg font-semibold">
        Signed-in devices
      </h2>
      <ul className="flex flex-col gap-2">
        {devices?.map((d) => (
          <li
            key={d.id}
            className="flex items-center justify-between gap-2 rounded-md border border-neutral-200 px-3 py-2 dark:border-neutral-800"
          >
            <span className="flex flex-col">
              <span>{deviceName(d.userAgent)}</span>
              <span className="text-xs text-neutral-500">
                {d.current
                  ? "This device"
                  : `Signed in ${day(d.signedInAt)} · last seen ${day(d.lastSeenAt)}`}
              </span>
            </span>
            {d.current && !protectedVault ? (
              <span className="text-xs text-neutral-500">
                Add a way back in first
              </span>
            ) : (
              <button
                type="button"
                disabled={busy}
                aria-label={`Sign out ${d.current ? "this device" : deviceName(d.userAgent)}`}
                onClick={() => setAsking(d)}
                className="text-xs underline"
              >
                Sign out
              </button>
            )}
          </li>
        ))}
      </ul>
      {asking && (
        <Confirm
          key={asking.id}
          device={asking}
          unsynced={asking.current && pending}
          busy={busy}
          onConfirm={() => signOut(asking)}
          onCancel={() => setAsking(null)}
        />
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}

/** Signed out on the server, but this browser refused to delete its copy. */
export class LeftBehindError extends Error {
  override name = "LeftBehindError";
  constructor() {
    super(
      "You're signed out, but this browser wouldn't delete its copy. Clear this site's data in the browser's settings.",
    );
  }
}

function Confirm({
  device,
  unsynced,
  busy,
  onConfirm,
  onCancel,
}: {
  device: SignedInDevice;
  unsynced: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const panel = useInlinePanel<HTMLDivElement>();
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Sign out"
      className="flex flex-col gap-2 rounded-md border border-neutral-300 p-4 dark:border-neutral-700"
    >
      {device.current ? (
        <p>
          Sign out of this device? It deletes the key and the records kept here.
          To come back, sign in and use your passkey, passphrase or recovery
          kit.
        </p>
      ) : (
        <>
          <p>
            Sign out {deviceName(device.userAgent)}? It stops getting anything
            new.
          </p>
          <p className="text-xs text-neutral-500">
            This can't erase what it already downloaded. If it's lost, lock or
            erase it too: whoever can open your email or passkey on it can sign
            in again.
          </p>
        </>
      )}
      {unsynced && (
        <p className="font-medium text-red-600">
          Some changes made here haven't synced yet. Signing out now loses them.
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={onConfirm}
        className={primary}
      >
        Yes, sign out
      </button>
      <button type="button" onClick={onCancel} className="underline">
        Cancel
      </button>
    </div>
  );
}

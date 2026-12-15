/**
 * Puts one record right after the server was restored from an older backup (ADR-0124). This
 * device may hold a newer copy than the server, or one the server no longer has at all. The
 * later edit wins by its sealed timestamp, never by what the server claims, so a server that
 * pretends to be restored can't roll a record back. Versions only ever go up, so the replay
 * floor of every other device holds.
 */
import type { HouseholdKey } from "@/crypto/household";
import {
  decodeRecord,
  encodeRecord,
  type PlainRecord,
  type SealedRecord,
} from "@/crypto/record-codec";
import type { LocalStore } from "@/db/local-store";
import { compareStamps } from "@/domain/lww";
import type { RemoteEnvelope } from "./engine";

export type Outcome =
  /** Server and device already agree. */
  | "same"
  /** The server's copy is the later one; this device now holds it. */
  | "taken"
  /** The server is behind; a push is queued. */
  | "queued"
  /** The server's copy does not open. Nothing changed. */
  | "rejected";

export interface ReconcileDeps {
  store: LocalStore;
  key: () => HouseholdKey;
  show: (record: PlainRecord) => void;
}

const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

export async function reconcile(
  { store, key, show }: ReconcileDeps,
  id: string,
  remote?: RemoteEnvelope,
): Promise<Outcome> {
  const k = key();
  const stored = await store.envelope(id);
  const pending = (await store.outbox()).find((o) => o.id === id);
  const local: SealedRecord | undefined = pending ?? stored;

  if (!remote) {
    if (!local) return "same";
    // The server lost this record, or never had it: offer ours as it is.
    await store.enqueue(local, 0);
    return "queued";
  }
  // An ordinary unsent edit stands; one that is itself being put back needs its new base.
  if (
    stored &&
    pending?.base === undefined &&
    stored.version === remote.version &&
    equal(stored.ciphertext, remote.ciphertext)
  )
    return "same";

  let theirs: PlainRecord;
  try {
    // No replay floor here: an older version is expected, and the timestamps decide below.
    theirs = await decodeRecord(k, remote, 0);
  } catch {
    return "rejected";
  }
  const mine = local && (await decodeRecord(k, local, 0).catch(() => null));
  const floor = stored?.version ?? 0;

  const order = mine ? compareStamps(mine, theirs) : -1;
  if (
    mine &&
    local &&
    (order > 0 || (order === 0 && local.version > remote.version))
  ) {
    if (local.version > remote.version) {
      await store.enqueue(local, remote.version);
    } else {
      const next = { ...mine, version: remote.version + 1 };
      await store.putEnvelopes([remote]);
      await store.enqueue(await encodeRecord(k, next), remote.version);
      show(next);
    }
    return "queued";
  }

  if (pending) await store.dequeue(id, pending.version);
  if (remote.version >= floor) {
    await store.putEnvelopes([remote]);
    show(theirs);
    return "taken";
  }
  // A later edit, made on the restored server at a version other devices would refuse as a
  // replay: seal it again above the highest version seen.
  const next = { ...theirs, version: floor + 1 };
  await store.enqueue(await encodeRecord(k, next), remote.version);
  show(next);
  return "queued";
}

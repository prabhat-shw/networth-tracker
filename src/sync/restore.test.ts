// The server goes back to an older backup while devices are ahead of it (#335, ADR-0124).
import { beforeEach, describe, expect, it } from "vitest";
import { FIRST_KID, type HouseholdKey } from "@/crypto/household";
import { generateDataKey, generateIdentityKeyPair } from "@/crypto/keys";
import { encodeRecord, type RecordContent } from "@/crypto/record-codec";
import type { LocalStore } from "@/db/local-store";
import { createRecordCache } from "@/db/record-cache";
import { createKeySession } from "@/features/lock/key-session";
import { createSyncEngine } from "./engine";
import { type FakeServer, fakeServer, memoryStore } from "./fakes";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const R1 = "1a000000-0000-4000-8000-000000000001";
const R2 = "1a000000-0000-4000-8000-000000000002";
const R3 = "1a000000-0000-4000-8000-000000000003";

let hdk: HouseholdKey;
let server: FakeServer;

beforeEach(async () => {
  hdk = { householdId: "hh", kid: FIRST_KID, key: await generateDataKey() };
  server = fakeServer();
});

async function device(store: LocalStore = memoryStore()) {
  const session = createKeySession({ autoLockMs: 3_600_000 });
  session.start(await generateIdentityKeyPair());
  session.setHouseholdKey(hdk);
  const cache = createRecordCache(session);
  const transport = server.connect();
  const engine = createSyncEngine({
    transport,
    store,
    cache,
    hdk: () => session.householdKey(),
  });
  return { store, cache, transport, engine };
}
type Device = Awaited<ReturnType<typeof device>>;

const content = (name: string, at: string): RecordContent => ({
  type: "account",
  schemaVersion: 1,
  data: { name },
  modifiedAt: `2026-12-15T${at}:00.000Z`,
  modifiedBy: ASHA,
});
const names = (d: Device) =>
  Object.fromEntries(
    d.cache.all().map((r) => [r.id, (r.data as { name: string }).name]),
  );

/** Runs every device until nothing moves, then checks that all of them and the server agree. */
async function settle(...devices: Device[]) {
  for (let i = 0; i < 3; i++) for (const d of devices) await d.engine.sync();
  const fresh = await device();
  await fresh.engine.sync();
  for (const d of devices) {
    expect(await d.engine.sync()).toMatchObject({
      pulled: 0,
      pushed: 0,
      rejected: 0,
      restored: 0,
      pending: false,
    });
    expect(names(d)).toEqual(names(fresh));
    for (const e of await d.store.envelopes())
      expect(server.rows.get(e.id)?.version).toBe(e.version);
  }
  return names(fresh);
}

describe("after the server is restored from an older backup", () => {
  it("puts back edits, new records and deletes the backup didn't have", async () => {
    const a = await device();
    const b = await device();
    await a.engine.write(R1, content("PPF", "09:00"));
    await a.engine.write(R2, content("Old FD", "09:00"));
    await a.engine.sync();
    const backup = server.backup();
    await a.engine.write(R1, content("PPF 2", "10:00"));
    await a.engine.sync();
    await a.engine.write(R1, content("PPF 3", "10:30"));
    await a.engine.write(R2, content("Old FD", "10:00"), true);
    await a.engine.write(R3, content("Gold", "10:00"));
    await a.engine.sync();
    await b.engine.sync();

    server.restore(backup);
    expect(await a.engine.sync()).toMatchObject({ restored: 3, pushed: 3 });
    expect(await settle(a, b)).toEqual({ [R1]: "PPF 3", [R3]: "Gold" });
    expect(server.rows.get(R2)?.deleted).toBe(true);
  });

  it("never misses a change made on the restored server by someone behind", async () => {
    const a = await device();
    const b = await device();
    await a.engine.write(R1, content("PPF", "09:00"));
    await a.engine.sync();
    await b.engine.sync();
    const backup = server.backup();
    for (const t of ["10:00", "10:01", "10:02"]) {
      await a.engine.write(R1, content(`PPF ${t}`, t));
      await a.engine.sync();
    }
    server.restore(backup);
    // B never saw those edits and adds its own records first; A was at a higher `seq`.
    await b.engine.write(R2, content("FD", "11:00"));
    await b.engine.sync();
    expect(await settle(b, a)).toEqual({ [R1]: "PPF 10:02", [R2]: "FD" });
  });

  it("keeps the later edit when both sides changed a record, above every version seen", async () => {
    const a = await device();
    await a.engine.write(R1, content("PPF", "09:00"));
    await a.engine.sync();
    const backup = server.backup();
    for (const t of ["10:00", "10:01", "10:02"]) {
      await a.engine.write(R1, content(`before ${t}`, t));
      await a.engine.sync();
    }
    server.restore(backup);
    const fresh = await device();
    await fresh.engine.sync();
    await fresh.engine.write(R1, content("after", "12:00"));
    await fresh.engine.sync();
    expect(server.rows.get(R1)?.version).toBe(2);

    await a.engine.sync();
    expect(server.rows.get(R1)?.version).toBe(5); // A's floor was 4
    expect(await settle(a, fresh)).toEqual({ [R1]: "after" });
  });

  it("keeps an unsent edit, and one made while a record is being put back", async () => {
    const a = await device();
    await a.engine.write(R1, content("PPF", "09:00"));
    await a.engine.sync();
    const backup = server.backup();
    await a.engine.write(R1, content("PPF 2", "10:00"));
    await a.engine.sync();
    await a.engine.write(R1, content("unsent", "11:00"));
    server.restore(backup);

    // The comparison runs, but the push doesn't get through.
    const push = a.transport.push;
    a.transport.push = async () => {
      throw new TypeError("offline");
    };
    await expect(a.engine.sync()).rejects.toThrow("offline");
    await a.engine.write(R1, content("on top", "11:30"));
    a.transport.push = push;
    expect(await settle(a)).toEqual({ [R1]: "on top" });
  });

  it("settles two devices that put back different versions of one record", async () => {
    const a = await device();
    const b = await device();
    await a.engine.write(R1, content("v1", "09:00"));
    await a.engine.sync();
    const backup = server.backup();
    await a.engine.write(R1, content("v2", "10:00"));
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.write(R1, content("v3", "11:00"));
    await a.engine.sync();
    server.restore(backup);
    // A compares first, B pushes first: A's push meets B's copy.
    const push = a.transport.push;
    a.transport.push = async (records) => {
      a.transport.push = push;
      await b.engine.sync();
      return push(records);
    };
    await a.engine.sync();
    expect(await settle(a, b)).toEqual({ [R1]: "v3" });
  });

  it("works again after a second restore of the same backup", async () => {
    const a = await device();
    await a.engine.write(R1, content("v1", "09:00"));
    await a.engine.sync();
    const backup = server.backup();
    await a.engine.write(R1, content("v2", "10:00"));
    await a.engine.sync();
    for (let i = 0; i < 2; i++) {
      server.restore(backup);
      expect(await settle(a)).toEqual({ [R1]: "v2" });
    }
  });

  it("a server that only claims a restore can't roll a record back", async () => {
    const a = await device();
    await a.engine.write(R1, content("old", "09:00"));
    await a.engine.sync();
    const old = server.backup();
    await a.engine.write(R1, content("new", "10:00"));
    await a.engine.sync();
    server.restore(old);
    await a.engine.sync();
    expect(names(a)).toEqual({ [R1]: "new" });
    expect((await a.store.envelope(R1))?.version).toBe(2);
  });

  it("keeps its copy when the restored one doesn't open, and stops if the era keeps moving", async () => {
    const a = await device();
    await a.engine.write(R1, content("PPF", "09:00"));
    await a.engine.sync();
    const rows = server.backup();
    const wrong = { ...hdk, key: await generateDataKey() };
    const forged = await encodeRecord(wrong, {
      id: R1,
      version: 2,
      deleted: false,
      ...content("forged", "12:00"),
    });
    server.restore(
      new Map([...rows].map(([id]) => [id, { ...forged, seq: 1 }])),
    );
    const pull = a.transport.pull;
    let era = 1;
    a.transport.pull = async (since) => ({
      ...(await pull(since)),
      restoredSeq: ++era * 10_000_000,
    });
    expect(await a.engine.sync()).toMatchObject({ rejected: 1, restored: 0 });
    expect(names(a)).toEqual({ [R1]: "PPF" });
  });
});

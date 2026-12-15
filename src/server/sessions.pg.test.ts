import { beforeAll, expect, it } from "vitest";
import * as schema from "./db/schema";
import { migratedDb } from "./db/test-db";
import { endSession, listSessions, type SessionsDeps } from "./sessions";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const BALA = "0b000000-0000-4000-8000-0000000000b1";
const ids = {
  laptop: "1a000000-0000-4000-8000-000000000001",
  phone: "1a000000-0000-4000-8000-000000000002",
  old: "1a000000-0000-4000-8000-000000000003",
  bala: "1b000000-0000-4000-8000-000000000001",
};
let deps: SessionsDeps;
let db: Awaited<ReturnType<typeof migratedDb>>;

beforeAll(async () => {
  db = await migratedDb();
  await db.insert(schema.user).values([
    { id: ASHA, name: "Asha", email: "asha@example.com" },
    { id: BALA, name: "Bala", email: "bala@example.com" },
  ]);
  const row = (id: string, userId: string, days: number, seen: number) => ({
    id,
    userId,
    token: `TOKEN-${id}`,
    ipAddress: "192.0.2.7",
    userAgent: `agent ${id}`,
    expiresAt: new Date(Date.now() + days * 86_400_000),
    updatedAt: new Date(Date.now() - seen * 86_400_000),
  });
  await db
    .insert(schema.session)
    .values([
      row(ids.phone, ASHA, 5, 2),
      row(ids.laptop, ASHA, 7, 0),
      row(ids.old, ASHA, -1, 8),
      row(ids.bala, BALA, 7, 0),
    ]);
  deps = {
    db,
    currentSession: async (h) => {
      const id = h.get("x-session");
      const all = await db.select().from(schema.session);
      return all.find((s) => s.id === id) ?? null;
    },
  };
}, 30_000);

const list = (id: string) =>
  listSessions(
    deps,
    new Request("http://x/", { headers: { "x-session": id } }),
  );
const end = (as: string, body: unknown) =>
  endSession(
    deps,
    new Request("http://x/", {
      method: "DELETE",
      headers: { "x-session": as, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

it("lists only the caller's live sessions, without tokens or addresses", async () => {
  expect((await list("nobody")).status).toBe(401);
  const text = await (await list(ids.laptop)).text();
  expect(text).not.toMatch(/TOKEN|192\.0\.2\.7/);
  const { sessions } = JSON.parse(text);
  expect(
    sessions.map((s: { id: string; current: boolean }) => [s.id, s.current]),
  ).toEqual([
    [ids.laptop, true],
    [ids.phone, false],
  ]);
});

it("ends the caller's own session, and never someone else's", async () => {
  expect((await end("nobody", { id: ids.phone })).status).toBe(401);
  expect((await end(ids.laptop, { id: "nope" })).status).toBe(400);
  expect((await end(ids.laptop, { id: ids.bala })).status).toBe(204);
  expect((await list(ids.bala)).status).toBe(200);
  expect((await end(ids.laptop, { id: ids.phone })).status).toBe(204);
  expect((await list(ids.phone)).status).toBe(401);
  expect((await list(ids.laptop)).status).toBe(200);
});

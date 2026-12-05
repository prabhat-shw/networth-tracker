// The benchmark series route (ADR-0080, #215) against real Postgres (PGlite + migrations).
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { benchmarkSeries } from "@/domain/insights/benchmark";
import type { Universe } from "@/domain/prices/universe";
import { priceUniverses } from "./db/schema";
import { migratedDb } from "./db/test-db";
import type { Db } from "./guard";
import { serveBenchmark } from "./price-series";
import { ingest } from "./prices";

let db: Db;
beforeAll(async () => {
  db = (await migratedDb()) as unknown as Db;
}, 60_000);
beforeEach(async () => {
  await db.delete(priceUniverses);
});

const file = (
  date: string,
  prices: Record<string, string>,
  dates?: Record<string, string>,
): Universe => ({
  kind: "index",
  date,
  fetchedAt: `${date}T18:00:00.000Z`,
  source: "test",
  currency: "INR",
  prices,
  ...(dates ? { dates } : {}),
});
const store = (u: Universe) =>
  ingest(
    { db, fetchUniverse: async () => ({ universe: u, skipped: 0 }) },
    "index",
    u.date,
  );

const signedIn = { sessionUser: async () => "u1" };
const get = (headers: Record<string, string> = {}) =>
  serveBenchmark(
    { db, ...signedIn },
    new Request("http://x/api/prices/benchmark", { headers }),
  );

describe("serveBenchmark", () => {
  it("needs a session, and 404s with no history", async () => {
    const res = await serveBenchmark(
      { db, sessionUser: async () => null },
      new Request("http://x/api/prices/benchmark"),
    );
    expect(res.status).toBe(401);
    expect((await get()).status).toBe(404);
  });

  it("serves every stored Nifty 50 close, oldest first, at the close's own date", async () => {
    await store(
      file("2026-12-04", { "NIFTY 50": "25698.9", "NIFTY BANK": "1" }),
    );
    await store(
      file("2026-12-02", { "NIFTY 50": "25500.1", "NIFTY BANK": "2" }),
    );
    // A file whose Nifty close is from the day before (dated apart): kept at that date.
    await store(
      file(
        "2026-12-03",
        { "NIFTY 50": "25600", X: "1" },
        { "NIFTY 50": "2026-12-01" },
      ),
    );
    await store(file("2026-11-30", { "NIFTY BANK": "3" }));

    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    const body = benchmarkSeries.parse(await res.json());
    expect(body).toEqual({
      code: "NIFTY 50",
      points: [
        ["2026-12-01", "25600"],
        ["2026-12-02", "25500.1"],
        ["2026-12-04", "25698.9"],
      ],
    });

    // The same bytes for anyone: a matching ETag answers 304.
    const etag = res.headers.get("etag") ?? "";
    expect((await get({ "if-none-match": etag })).status).toBe(304);
    await store(file("2026-12-05", { "NIFTY 50": "25700" }));
    expect((await get({ "if-none-match": etag })).status).toBe(200);
  });
});

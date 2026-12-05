// Index history backfill (ADR-0079, #214) against real Postgres (PGlite + committed migrations).
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FeedResult, UniverseKind } from "@/domain/prices/universe";
import { priceUniverses } from "./db/schema";
import { migratedDb } from "./db/test-db";
import type { Db } from "./guard";
import {
  BACKFILL_DAYS,
  BACKFILL_MAX_MISSES,
  BACKFILL_PER_RUN,
  backfillStep,
} from "./price-backfill";
import { ingest } from "./prices";

let db: Db;
beforeAll(async () => {
  db = (await migratedDb()) as unknown as Db;
}, 60_000);
beforeEach(async () => {
  await db.delete(priceUniverses);
});

const TODAY = "2026-12-04"; // a Friday

/** A feed that answers for every date except `missing`, and records what it was asked. */
function feed(missing: (date: string) => boolean = () => false) {
  const asked: string[] = [];
  const fetchUniverse = async (
    kind: UniverseKind,
    date: string,
  ): Promise<FeedResult> => {
    asked.push(date);
    if (missing(date)) throw new Error("404");
    return {
      universe: {
        kind,
        date,
        fetchedAt: `${date}T18:00:00.000Z`,
        source: "test",
        currency: "INR",
        prices: { "NIFTY 50": "25000", "NIFTY BANK": "60000" },
      },
      skipped: 0,
    };
  };
  return { asked, deps: { db, fetchUniverse } };
}

const dates = async () =>
  (await db.select({ d: priceUniverses.date }).from(priceUniverses))
    .map((r) => r.d)
    .sort();

describe("backfillStep", () => {
  it("waits for the first daily file", async () => {
    const { asked, deps } = feed();
    expect(await backfillStep(deps, "index", TODAY)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("walks back from the oldest file over weekdays only, a batch per run", async () => {
    const { asked, deps } = feed();
    await ingest(deps, "index", TODAY);
    asked.length = 0;
    const out = await backfillStep(deps, "index", TODAY);
    expect(out).toHaveLength(BACKFILL_PER_RUN);
    expect(out.every((r) => r.status === "stored")).toBe(true);
    // Newest first: Thu 3 Dec, Wed 2 Dec, … skipping 28–29 Nov.
    expect(asked.slice(0, 6)).toEqual([
      "2026-12-03",
      "2026-12-02",
      "2026-12-01",
      "2026-11-30",
      "2026-11-27",
      "2026-11-26",
    ]);
    // The next run carries on from the new oldest day.
    asked.length = 0;
    await backfillStep(deps, "index", TODAY);
    expect(asked[0]).toBe("2026-10-29");
  });

  it("skips a holiday, and stops for the run when the feed looks down", async () => {
    const { asked, deps } = feed((d) => d === "2026-12-02" || d < "2026-11-20");
    await ingest(deps, "index", TODAY);
    asked.length = 0;
    const out = await backfillStep(deps, "index", TODAY);
    expect(out.find((r) => r.status === "failed")).toBeDefined();
    expect(await dates()).toContain("2026-12-01");
    expect(await dates()).not.toContain("2026-12-02");
    // 20 Nov is the last good day; then five misses in a row end the run.
    expect(asked.at(-1)).toBe(
      ["2026-11-19", "2026-11-18", "2026-11-17", "2026-11-16", "2026-11-13"][
        BACKFILL_MAX_MISSES - 1
      ],
    );
  });

  it("stops once a year is covered", async () => {
    const { asked, deps } = feed();
    const yearAgo = new Date(
      Date.parse(`${TODAY}T00:00:00Z`) - BACKFILL_DAYS * 86_400_000,
    )
      .toISOString()
      .slice(0, 10);
    await ingest(deps, "index", yearAgo);
    asked.length = 0;
    expect(await backfillStep(deps, "index", TODAY)).toEqual([]);
    expect(asked).toEqual([]);
  });
});

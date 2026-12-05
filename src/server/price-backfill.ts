/**
 * Index history (ADR-0079, #214). The benchmark needs a year of daily index closes, and the
 * daily ingest only ever adds today. After each run, `backfillStep` walks back from the oldest
 * stored day, one weekday file at a time, until a year is covered. Each file is NSE's public
 * all-indices close for a date, the same for everyone, so nothing here names a household.
 */
import { asc, eq } from "drizzle-orm";
import type { UniverseKind } from "@/domain/prices/universe";
import { priceUniverses } from "./db/schema";
import { type IngestDeps, type IngestResult, ingest } from "./prices";

/** How far back the history reaches. Well inside `RETENTION_DAYS`. */
export const BACKFILL_DAYS = 366;
/** Files fetched per run: polite to NSE, and well inside the cron's time limit. */
export const BACKFILL_PER_RUN = 25;
/** Market holidays never run this long, so this many misses in a row means the feed is down. */
export const BACKFILL_MAX_MISSES = 5;

const DAY_MS = 86_400_000;
const shift = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
const weekend = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
};

/**
 * Fetches up to `BACKFILL_PER_RUN` weekdays before the oldest stored `kind` file, newest
 * first. Does nothing until a first file is stored, or once the history reaches back
 * `BACKFILL_DAYS` from `today`. A holiday's missing file is just skipped.
 */
export async function backfillStep(
  deps: IngestDeps,
  kind: UniverseKind,
  today: string,
): Promise<IngestResult[]> {
  const [oldest] = await deps.db
    .select({ date: priceUniverses.date })
    .from(priceUniverses)
    .where(eq(priceUniverses.kind, kind))
    .orderBy(asc(priceUniverses.date))
    .limit(1);
  const floor = shift(today, -BACKFILL_DAYS);
  const out: IngestResult[] = [];
  let misses = 0;
  for (
    let day = oldest ? shift(oldest.date, -1) : floor;
    oldest && day > floor && out.length < BACKFILL_PER_RUN;
    day = shift(day, -1)
  ) {
    if (weekend(day)) continue;
    const r = await ingest(deps, kind, day);
    out.push(r);
    misses = r.status === "stored" ? 0 : misses + 1;
    if (misses >= BACKFILL_MAX_MISSES) break;
  }
  return out;
}

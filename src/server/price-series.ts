/**
 * `GET /api/prices/benchmark` (ADR-0080, #215): every stored Nifty 50 close, as one series.
 * The client needs closes on its own cash-flow dates, and asking for those dates would tell
 * the server when the household moved money. So the whole series goes to every caller, the
 * same bytes for everyone, built from the public `index` universes (ADR-0079).
 */
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { asc, eq } from "drizzle-orm";
import type { BenchmarkSeries } from "@/domain/insights/benchmark";
import { NIFTY_50 } from "@/domain/prices/indices";
import type { Universe } from "@/domain/prices/universe";
import { priceUniverses } from "./db/schema";
import { type Db, deny, type SessionUser } from "./guard";

/** The series from the stored files, oldest first, one close per date. */
export async function benchmarkPoints(
  db: Db,
  code = NIFTY_50,
): Promise<BenchmarkSeries["points"]> {
  const rows = await db
    .select({ gzip: priceUniverses.gzip })
    .from(priceUniverses)
    .where(eq(priceUniverses.kind, "index"))
    .orderBy(asc(priceUniverses.date));
  const byDate = new Map<string, string>();
  for (const row of rows) {
    const u = JSON.parse(gunzipSync(row.gzip).toString("utf8")) as Universe;
    if (!Object.hasOwn(u.prices, code)) continue;
    const date =
      u.dates && Object.hasOwn(u.dates, code) ? u.dates[code] : u.date;
    byDate.set(date, u.prices[code]);
  }
  return [...byDate].sort(([a], [b]) => (a < b ? -1 : 1));
}

/** Needs a session (abuse control) but never reads who it is. 404 until a close is stored. */
export async function serveBenchmark(
  deps: { db: Db; sessionUser: SessionUser },
  request: Request,
): Promise<Response> {
  if (!(await deps.sessionUser(request.headers))) return deny(401);
  const points = await benchmarkPoints(deps.db);
  if (points.length === 0) return deny(404);
  const body = JSON.stringify({
    code: NIFTY_50,
    points,
  } satisfies BenchmarkSeries);
  const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 27)}"`;
  const headers = new Headers({ etag, "cache-control": "private, no-cache" });
  const match = request.headers.get("if-none-match");
  if (match?.split(",").some((t) => t.trim() === etag))
    return new Response(null, { status: 304, headers });
  headers.set("content-type", "application/json");
  return new Response(body, { headers });
}

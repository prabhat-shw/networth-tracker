/**
 * The Nifty 50 benchmark (ADR-0080, #215): what the household's own money, on its own dates,
 * would have earned in the index. Pure. Index levels are decimal strings; their ratios are
 * dimensionless growth factors in float64, and the one money result (the terminal value) is
 * rounded half-up to the paisa once (ADR-0071 §3).
 */
import { z } from "zod";
import type { Paise } from "../money";
import { isPrice } from "../prices/price";
import { type Flow, xirr } from "./xirr";

/** The wire format of `/api/prices/benchmark`: every stored close, oldest first. */
export const benchmarkSeries = z.strictObject({
  code: z.string().min(1).max(32),
  points: z.array(
    z.tuple([z.iso.date(), z.string().refine(isPrice, "an index level")]),
  ),
});
export type BenchmarkSeries = z.infer<typeof benchmarkSeries>;

/** A close older than this, for a date, means the history has a hole there. */
export const MAX_CLOSE_GAP_DAYS = 7;

const days = (from: string, to: string) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
  86_400_000;

/**
 * The index level at `date`: the last close on or before it (weekends and holidays have
 * none). Undefined before the series starts, or when that close is over a week old.
 */
export function closeOn(
  points: BenchmarkSeries["points"],
  date: string,
): number | undefined {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] <= date) lo = mid + 1;
    else hi = mid;
  }
  const hit = points[lo - 1];
  if (!hit || days(hit[0], date) > MAX_CLOSE_GAP_DAYS) return undefined;
  const level = Number(hit[1]);
  return level > 0 ? level : undefined;
}

/**
 * The money-weighted return of putting the opening value and every flow (investor's side:
 * money in is negative) into the index on the same dates, valued at `closeDate`. `null` when
 * the series doesn't cover a date, or the return has no answer.
 */
export function benchmarkReturn(
  open: { date: string; value: Paise },
  flows: readonly Flow[],
  closeDate: string,
  points: BenchmarkSeries["points"],
): number | null {
  const end = closeOn(points, closeDate);
  const start = closeOn(points, open.date);
  if (end === undefined || start === undefined) return null;
  let growth = (open.value * end) / start;
  for (const f of flows) {
    const at = closeOn(points, f.date);
    if (at === undefined) return null;
    growth += (-f.amount * end) / at;
  }
  const terminal: Paise = Math.round(growth);
  return xirr([
    { date: open.date, amount: -open.value },
    ...flows,
    { date: closeDate, amount: terminal },
  ]);
}

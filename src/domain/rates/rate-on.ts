/**
 * Dated-rate lookup (#295, ADR-0114). Pure; dates are `YYYY-MM-DD` strings in IST calendar
 * terms, compared as text. The accrual maths (#296) asks for the rate per period from here.
 */
import {
  RATES,
  type RateKind,
  type RatePeriod,
  type RateSeries,
} from "./table";

export interface Period {
  /** First day, `YYYY-MM-DD`. */
  start: string;
  /** Last day, `YYYY-MM-DD`. */
  end: string;
}

export interface RateOn {
  bps: number;
  /** The period the date falls in. */
  period: Period;
  /** The table has no declared rate for this date yet: the last one stands in. */
  carried: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The last day of a month, 1-based. */
const lastDay = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The quarter (Apr–Jun, Jul–Sep, Oct–Dec, Jan–Mar) or financial year a date falls in. */
export function periodOf(period: RatePeriod, date: string): Period {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  if (period === "fy") {
    const start = month >= 4 ? year : year - 1;
    return { start: `${start}-04-01`, end: `${start + 1}-03-31` };
  }
  const first = month - ((month - 1) % 3);
  const last = first + 2;
  return {
    start: `${year}-${pad(first)}-01`,
    end: `${year}-${pad(last)}-${pad(lastDay(year, last))}`,
  };
}

const isRateKind = (kind: string): kind is RateKind =>
  Object.hasOwn(RATES, kind);

/**
 * The declared rate for `kind` on `date`; `null` before the table starts (the estimate stays
 * manual). Throws a `RangeError` for a kind the table doesn't cover: a caller bug, since
 * fixed-rate kinds carry their own rate (ADR-0113 §5).
 */
export function rateOn(
  kind: string,
  date: string,
  table: Readonly<Record<RateKind, RateSeries>> = RATES,
): RateOn | null {
  if (!isRateKind(kind)) throw new RangeError(`no declared rates for ${kind}`);
  const series = table[kind];
  const row = series.rows.filter((r) => r.from <= date).at(-1);
  if (!row) return null;
  return {
    bps: row.bps,
    period: periodOf(series.period, date),
    carried: date > series.through,
  };
}

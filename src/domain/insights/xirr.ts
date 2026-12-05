/**
 * Returns (UX.md §11.2, ADR-0071 §7, ADR-0077). Rates are dimensionless float64; money stays
 * integer paise and only enters here as the cash-flow amounts (ADR-0071 §3's boundary).
 */
import type { Paise } from "../money";

/** One dated cash flow, from the investor's side: money put in is negative, money out positive. */
export interface Flow {
  date: string;
  amount: Paise;
}

const DAY_MS = 86_400_000;
const days = (from: string, to: string) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;

/** Years between two ISO dates, on the spreadsheet's 365-day year. */
export const yearsBetween = (from: string, to: string) => days(from, to) / 365;

/**
 * The annual rate `r` at which the flows' net present value is zero, as a spreadsheet's
 * `XIRR()` defines it: Σ amount / (1 + r)^(days since the first flow / 365) = 0. Solved by
 * bisection between −99.9999% and +1,000,000%. `null` when there's no answer: fewer than
 * two flows, all on one side, all on one day, or no sign change in the bracket.
 */
export function xirr(flows: readonly Flow[]): number | null {
  const live = flows.filter((f) => f.amount !== 0);
  if (live.length < 2) return null;
  if (!live.some((f) => f.amount > 0) || !live.some((f) => f.amount < 0))
    return null;
  const first = live.reduce((a, f) => (f.date < a ? f.date : a), live[0].date);
  const t = live.map((f) => yearsBetween(first, f.date));
  if (t.every((x) => x === 0)) return null;
  const npv = (r: number) =>
    live.reduce((s, f, i) => s + f.amount / (1 + r) ** t[i], 0);

  let lo = -0.999999;
  let hi = 10_000;
  let fLo = npv(lo);
  const fHi = npv(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0)
    return null;
  for (let i = 0; i < 300 && hi - lo > 1e-12; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (fMid === 0) return mid;
    if (fLo * fMid < 0) hi = mid;
    else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

/**
 * Compound annual growth from `start` to `end` over `years`: (end / start)^(1 / years) − 1.
 * `null` unless both values are positive and time has passed.
 */
export function cagr(start: Paise, end: Paise, years: number): number | null {
  if (start <= 0 || end <= 0 || !(years > 0)) return null;
  return (end / start) ** (1 / years) - 1;
}

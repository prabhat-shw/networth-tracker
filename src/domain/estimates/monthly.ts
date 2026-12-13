/**
 * PPF, SSY and EPF (#296, ADR-0115): interest worked out month by month at the declared rate
 * (ADR-0114) and credited once a year, on 31 March, rounded to the rupee.
 *
 * - PPF and SSY earn on the lowest balance between the close of the 5th and the month's
 *   end: a deposit counts from its month if made by the 5th, a withdrawal from its month.
 * - EPF earns on the balance at the month's start: a contribution counts from the next month,
 *   a withdrawal stops earning in its own month.
 */
import type { Paise } from "../money";
import { rateOn } from "../rates/rate-on";
import { RATES } from "../rates/table";
import { addMonths, monthEnd, monthStart } from "./calendar";
import { type Accrual, MICRO, MONTHLY_BPS, roundDiv, toUnit } from "./growth";

export interface MonthlyInput {
  kind: "ppf" | "ssy" | "epf";
  /** The balance on `asOf`, credited interest included. */
  base: Paise;
  asOf: string;
  today: string;
  /** Deposits (positive) and withdrawals (negative) dated after `asOf`. */
  flows: readonly { date: string; amount: Paise }[];
  /** No interest for months that start after this date (SSY at maturity). */
  stopAfter?: string;
}

const RUPEE = BigInt(100);

/** The balance today, with interest to the end of the last whole month. */
export function monthlyAccrual(
  input: MonthlyInput,
  table = RATES,
): Accrual | null {
  const { kind, asOf, today } = input;
  const flows = input.flows.filter((f) => f.date > asOf && f.date <= today);
  const fifth = kind !== "epf";
  let credited = BigInt(0);
  let accrued = BigInt(0);
  let carried = false;
  let through = asOf;
  for (let m = monthStart(asOf); monthEnd(m) <= today; m = addMonths(m, 1)) {
    if (input.stopAfter && m > input.stopAfter) break;
    const cut = fifth ? `${m.slice(0, 8)}05` : m;
    // The base is known only from `asOf`: a month it can't have earned in is skipped.
    if (asOf > cut) continue;
    const rate = rateOn(kind, m, table);
    if (!rate) return null;
    carried ||= rate.carried;
    const end = monthEnd(m);
    let lowest = BigInt(input.base) + credited;
    for (const f of flows) {
      const counts =
        f.amount < 0 ? f.date <= end : fifth ? f.date <= cut : f.date < m;
      if (counts) lowest += BigInt(f.amount);
    }
    if (lowest > BigInt(0))
      accrued += roundDiv(lowest * BigInt(rate.bps) * MICRO, MONTHLY_BPS);
    through = end;
    if (m.slice(5, 7) === "03") {
      credited += toUnit(accrued, RUPEE);
      accrued = BigInt(0);
    }
  }
  const moved = flows.reduce((t, f) => t + f.amount, 0);
  return {
    value: input.base + moved + Number(credited + toUnit(accrued, BigInt(1))),
    through,
    carried,
  };
}

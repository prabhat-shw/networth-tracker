/**
 * Schedules for money lent and chit funds (#299, ADR-0113 §8, ADR-0117). Pure and
 * integer-only: what a loan to someone or a chit is worth on `today`, from the record's own
 * `value` on its `asOf`. `null` when there is nothing to estimate, and the value stays manual.
 */
import type { Paise } from "../money";
import type { AssetData } from "../records/asset";
import { addMonths, monthPosition, stepsBetween } from "./calendar";
import { type Accrual, interestMicro, MICRO, toUnit } from "./growth";

type Of<K extends AssetData["kind"]> = Extract<AssetData, { kind: K }>;

/** Money lent more (positive) or repaid (negative) on a date. */
export type Flow = { date: string; amount: Paise };

const ZERO = BigInt(0);
const PAISA = BigInt(1);

/**
 * What is owed on `today`: the base on `asOf` earns interest at `interestBps` a year (none
 * when blank), simple by default or compounded on each yearly anniversary of `asOf`.
 * A repayment settles interest due first, then principal (ADR-0117), and the amount owed never
 * goes below ₹0. With no rate and no repayment since `asOf`, the typed value stands.
 */
export function moneyLent(
  d: Of<"moneyLent">,
  flows: readonly Flow[],
  today: string,
): Accrual | null {
  const bps = d.interestBps ?? 0;
  const after = flows
    .filter((f) => f.date > d.asOf && f.date <= today)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (bps === 0 && after.length === 0) return null;
  const steps =
    d.compounding === "yearly" ? stepsBetween(d.asOf, 12, d.asOf, today) : [];
  const events = [
    ...steps.map((date) => ({ date, amount: null as Paise | null })),
    ...after,
  ].sort((x, y) =>
    x.date === y.date
      ? Number(y.amount === null) - Number(x.amount === null)
      : x.date < y.date
        ? -1
        : 1,
  );
  let principal = BigInt(d.value);
  /** Interest due, in micro-paise. */
  let due = ZERO;
  let at = d.asOf;
  for (const e of events) {
    due += interestMicro(principal, bps, d.asOf, at, e.date);
    at = e.date;
    if (e.amount === null) {
      // A yearly anniversary: interest due joins the principal, to the paisa.
      principal += toUnit(due, PAISA);
      due = ZERO;
    } else if (e.amount > 0) principal += BigInt(e.amount);
    else {
      const paid = BigInt(-e.amount);
      const interest = toUnit(due, PAISA);
      if (paid <= interest) due -= paid * MICRO;
      else {
        principal -= paid - interest;
        due = ZERO;
        if (principal < ZERO) principal = ZERO;
      }
    }
  }
  due += interestMicro(principal, bps, d.asOf, at, today);
  return {
    value: Number(principal + toUnit(due, PAISA)),
    through: today,
    carried: false,
  };
}

/**
 * A chit after its prize (#315, ADR-0113 §8): the asset is ₹0 (the prize sits in whichever
 * account received it) and the instalments still to pay are owed. Paid months keep counting
 * one per monthly anniversary of `asOf`, so the amount owed falls to ₹0 at the last month.
 * `null` before the prize month, or with no prize month recorded.
 */
export function chitWon(
  d: Of<"chitFund">,
  today: string,
): { owed: Paise; through: string } | null {
  if (d.prizeMonth === undefined || today < d.asOf) return null;
  const months = monthPosition(d.asOf, today).k;
  if (d.monthsPaid + months < d.prizeMonth) return null;
  const added = Math.min(months, d.monthsTotal - d.monthsPaid);
  return {
    owed: (d.monthsTotal - d.monthsPaid - added) * d.instalment,
    through: added > 0 ? addMonths(d.asOf, added) : d.asOf,
  };
}

/**
 * A chit before its prize: the instalments typed in `value` on `asOf`, plus one instalment on
 * each monthly anniversary of `asOf` since, until `monthsTotal` are paid. Once the paid months
 * reach `prizeMonth`, `chitWon` takes over; a finished chit's value stands.
 */
export function chitFund(d: Of<"chitFund">, today: string): Accrual | null {
  if (d.monthsPaid >= d.monthsTotal) return null;
  const months = monthPosition(d.asOf, today).k;
  if (d.prizeMonth !== undefined && d.monthsPaid + months >= d.prizeMonth)
    return null;
  const added = Math.min(months, d.monthsTotal - d.monthsPaid);
  return {
    value: d.value + added * d.instalment,
    through: added > 0 ? addMonths(d.asOf, added) : d.asOf,
    carried: false,
  };
}

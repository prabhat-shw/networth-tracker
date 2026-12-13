/**
 * Interest growth on a balance (#296, ADR-0115). Pure and integer-only: interest builds up in
 * micro-paise (`bigint`) and is rounded once, when it is credited. Time runs in months on the
 * instrument's own anniversaries, so a full month, quarter or year earns exactly its share
 * of the yearly rate, whatever its length in days.
 */
import type { Paise } from "../money";
import { monthPosition, stepsBetween } from "./calendar";

/** An estimate grown from a record's base (ADR-0113 §1–2). */
export interface Accrual {
  value: Paise;
  /** The date interest is counted to: today, a maturity, or the last whole month. */
  through: string;
  /** A rate came from past the table's declared end (ADR-0114 §3). */
  carried: boolean;
}

/** One paisa in micro-paise. */
export const MICRO = BigInt(1_000_000);
const TWO = BigInt(2);
/** Bps per year → per month: 10 000 × 12. */
export const MONTHLY_BPS = BigInt(120_000);

/** `n / d` rounded half away from zero; `d` > 0. */
export function roundDiv(n: bigint, d: bigint): bigint {
  const sign = n < BigInt(0) ? BigInt(-1) : BigInt(1);
  const abs = n * sign;
  return (sign * (abs * TWO + d)) / (d * TWO);
}

/** Micro-paise rounded half-up to a whole `unit` of paise (1: paisa, 100: rupee), in paise. */
export const toUnit = (micro: bigint, unit: bigint): bigint =>
  roundDiv(micro, MICRO * unit) * unit;

/** Micro-paise earned by `balance` at `bps` a year from `from` to `to` on `anchor`'s clock. */
export function interestMicro(
  balance: bigint,
  bps: number,
  anchor: string,
  from: string,
  to: string,
): bigint {
  if (to <= from) return BigInt(0);
  const a = monthPosition(anchor, from);
  const b = monthPosition(anchor, to);
  // (b.k + b.d/b.D) − (a.k + a.d/a.D), over a.D × b.D.
  const num =
    BigInt(b.k - a.k) * BigInt(a.D * b.D) +
    BigInt(b.d * a.D) -
    BigInt(a.d * b.D);
  const den = BigInt(a.D * b.D) * MONTHLY_BPS;
  return roundDiv(balance * BigInt(bps) * MICRO * num, den);
}

export interface GrowInput {
  /** The clock: steps fall every `stepMonths` from here, and months are counted from it. */
  anchor: string;
  base: Paise;
  from: string;
  to: string;
  bps: number;
  stepMonths: number;
  /** Interest leaves at each step (a payout) instead of joining the balance. */
  payout: boolean;
  /** Money added (or, negative, taken) on a date in `(from, to]`. */
  flows?: readonly { date: string; amount: Paise }[];
  /** Credits round to this many paise: 1 (paisa) or 100 (rupee). */
  unit?: 1 | 100;
}

/**
 * The balance on `to`: `base` on `from`, plus flows, with interest credited at each step and
 * the interest since the last step added (to the paisa) but not yet credited.
 */
export function grow(input: GrowInput): Paise {
  const unit = BigInt(input.unit ?? 1);
  const { anchor, bps, from, to } = input;
  const events = [
    ...stepsBetween(anchor, input.stepMonths, from, to).map((date) => ({
      date,
      step: true,
      amount: 0,
    })),
    ...(input.flows ?? [])
      .filter((f) => f.date > from && f.date <= to)
      .map((f) => ({ date: f.date, step: false, amount: f.amount })),
  ].sort((x, y) =>
    x.date === y.date
      ? Number(y.step) - Number(x.step)
      : x.date < y.date
        ? -1
        : 1,
  );
  let balance = BigInt(input.base);
  let accrued = BigInt(0);
  let at = from;
  for (const e of events) {
    accrued += interestMicro(balance, bps, anchor, at, e.date);
    at = e.date;
    if (e.step) {
      const credit = toUnit(accrued, unit);
      accrued = BigInt(0);
      if (!input.payout) balance += credit;
    } else balance += BigInt(e.amount);
  }
  accrued += interestMicro(balance, bps, anchor, at, to);
  return Number(balance + toUnit(accrued, BigInt(1)));
}

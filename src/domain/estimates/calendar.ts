/**
 * Calendar helpers for accrual (#296, ADR-0115). Dates are `YYYY-MM-DD` calendar strings,
 * compared as text; arithmetic goes through UTC so no time zone can shift a day.
 */

/** The IST calendar date at `now`: days (snapshots, accrual) roll over at midnight in India. */
export const istDate = (now: Date) =>
  new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

const pad = (n: number) => String(n).padStart(2, "0");

const parts = (iso: string) =>
  [
    Number(iso.slice(0, 4)),
    Number(iso.slice(5, 7)),
    Number(iso.slice(8)),
  ] as const;

/** Days in a month, 1-based. */
export const daysIn = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** `n` months after `iso`, the day clamped to the month's end (31 Jan + 1 → 28/29 Feb). */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = parts(iso);
  const index = y * 12 + (m - 1) + n;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${pad(month)}-${pad(Math.min(d, daysIn(year, month)))}`;
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export const daysBetween = (a: string, b: string) =>
  Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000,
  );

/** The first day of `iso`'s month. */
export const monthStart = (iso: string) => `${iso.slice(0, 8)}01`;

/** The last day of `iso`'s month. */
export function monthEnd(iso: string): string {
  const [y, m] = parts(iso);
  return `${iso.slice(0, 8)}${pad(daysIn(y, m))}`;
}

/**
 * Where `date` sits on the monthly anniversaries of `anchor`: `k` whole months, then `d` of
 * the `D` days to the next anniversary. Time in months is `k + d / D`, so a full month (or
 * quarter, or year) is exact whatever its length in days.
 */
export function monthPosition(
  anchor: string,
  date: string,
): { k: number; d: number; D: number } {
  const [ay, am] = parts(anchor);
  const [y, m] = parts(date);
  let k = (y - ay) * 12 + (m - am);
  while (addMonths(anchor, k) > date) k--;
  while (addMonths(anchor, k + 1) <= date) k++;
  const from = addMonths(anchor, k);
  return {
    k,
    d: daysBetween(from, date),
    D: daysBetween(from, addMonths(anchor, k + 1)),
  };
}

/** The anniversaries `anchor + i × every` months that fall in `(after, upTo]`, in order. */
export function stepsBetween(
  anchor: string,
  every: number,
  after: string,
  upTo: string,
): string[] {
  const out: string[] = [];
  const { k } = monthPosition(anchor, after < anchor ? anchor : after);
  let i = Math.max(0, Math.floor(k / every));
  for (;;) {
    const date = addMonths(anchor, i * every);
    if (date > upTo) return out;
    if (date > after) out.push(date);
    i++;
  }
}

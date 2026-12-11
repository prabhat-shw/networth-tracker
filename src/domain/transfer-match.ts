/**
 * Transfer matcher (#268, ADR-0111): suggests which unlinked legs are the two sides of one
 * transfer, so imported bank lines can be paired (ADR-0062). It only suggests: linking
 * happens when the user confirms, through `linkTransfer`.
 */
import type { Leg } from "./transaction-entry";

/** How far apart, in days, the two legs of a suggested transfer may be dated. */
export const TRANSFER_WINDOW_DAYS = 3;

export interface TransferSuggestion {
  out: Leg;
  in: Leg;
  /** Days between the two legs' dates (0 to `TRANSFER_WINDOW_DAYS`). */
  days: number;
}

const DAY_MS = 86_400_000;

/** Days since the epoch for an ISO `YYYY-MM-DD` date. */
function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) / DAY_MS;
}

const byDateThenId = (a: Leg, b: Leg) =>
  a.data.date === b.data.date
    ? a.id.localeCompare(b.id)
    : a.data.date.localeCompare(b.data.date);

/**
 * Pairs of unlinked legs that look like one transfer: an `out` leg on a bank account and an
 * `in` leg of the same amount on another account, dated at most 3 days apart either way.
 * Each leg is in at most one suggestion. Closest dates pair first; ties go to the earlier
 * `out` leg, then the earlier `in` leg (date, then id), so the result is stable.
 */
export function suggestTransfers(
  legs: readonly Leg[],
  bankAccounts: ReadonlySet<string>,
): TransferSuggestion[] {
  const unlinked = legs.filter((l) => l.data.transferId === undefined);
  const ins = new Map<number, Leg[]>();
  for (const l of unlinked)
    if (l.data.kind === "in")
      ins.set(l.data.amount, [...(ins.get(l.data.amount) ?? []), l]);

  const candidates: TransferSuggestion[] = [];
  for (const out of unlinked) {
    if (out.data.kind !== "out" || !bankAccounts.has(out.data.accountId))
      continue;
    const day = dayNumber(out.data.date);
    for (const into of ins.get(out.data.amount) ?? []) {
      if (into.data.accountId === out.data.accountId) continue;
      const days = Math.abs(dayNumber(into.data.date) - day);
      if (days <= TRANSFER_WINDOW_DAYS)
        candidates.push({ out, in: into, days });
    }
  }
  candidates.sort(
    (a, b) =>
      a.days - b.days || byDateThenId(a.out, b.out) || byDateThenId(a.in, b.in),
  );

  const used = new Set<string>();
  const picked: TransferSuggestion[] = [];
  for (const c of candidates) {
    if (used.has(c.out.id) || used.has(c.in.id)) continue;
    used.add(c.out.id);
    used.add(c.in.id);
    picked.push(c);
  }
  return picked.sort((a, b) => byDateThenId(a.out, b.out));
}

/** The two legs to save once the user confirms: unchanged but for one shared `transferId`. */
export function linkTransfer(
  suggestion: TransferSuggestion,
  transferId: string,
): [Leg, Leg] {
  return [
    { id: suggestion.out.id, data: { ...suggestion.out.data, transferId } },
    { id: suggestion.in.id, data: { ...suggestion.in.data, transferId } },
  ];
}

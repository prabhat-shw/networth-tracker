/**
 * Leg dedupe for statement imports (#259, ADR-0098 §7). A leg's fingerprint is account + date
 * + kind + amount + its occurrence index among identical legs, so two equal SIPs on one day
 * are two legs, and re-importing the same statement adds none. Imports only add legs: they
 * never edit or delete one.
 */
import type { Paise } from "@/domain/money";
import type { TransactionKind } from "@/domain/records/transaction";

export interface LegKey {
  kind: TransactionKind;
  date: string;
  amount: Paise;
}

export const legFingerprint = (
  leg: LegKey,
  accountId: string,
  occurrence = 0,
): string => [accountId, leg.date, leg.kind, leg.amount, occurrence].join("|");

/** Each leg's fingerprint, numbering identical legs 0, 1, 2… in list order. */
export function legFingerprints(
  legs: readonly LegKey[],
  accountId: string,
): string[] {
  const seen = new Map<string, number>();
  return legs.map((leg) => {
    const base = legFingerprint(leg, accountId);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return legFingerprint(leg, accountId, n);
  });
}

/**
 * The `incoming` legs not already on the account (multiset semantics). `existing` may hold
 * other accounts' legs; those with a different `accountId` are skipped.
 */
export function newLegs<L extends LegKey>(
  existing: readonly (LegKey & { accountId?: string })[],
  incoming: readonly L[],
  accountId: string,
): L[] {
  const mine = existing.filter(
    (l) => l.accountId === undefined || l.accountId === accountId,
  );
  const have = new Set(legFingerprints(mine, accountId));
  const prints = legFingerprints(incoming, accountId);
  return incoming.filter((_, i) => !have.has(prints[i] as string));
}

/**
 * Statement history → tax lots and transaction legs (#259, ADR-0098 §6, ADR-0103). A CAS
 * folio or a broker tradebook is a list of dated movements; replaying it FIFO gives the lots
 * still held, and every movement of money gives an `in` or `out` leg for XIRR. Pure and
 * integer-only: units in 10⁻⁸ (units.ts), money in paise. Knows no parser: adapters map
 * their own row types onto `Movement` (CAS: parsers/cas/movements.ts).
 */
import { consumeFifo } from "@/domain/lots";
import type { Paise } from "@/domain/money";
import { GRANDFATHER_DATE, type Lot } from "@/domain/records/common";
import type { TransactionKind } from "@/domain/records/transaction";
import { formatUnits, isQuantity, sumUnits, toUnits } from "@/domain/units";

/**
 * `buy`: units in, money in (a lot and an `in` leg). `sell`: units out FIFO, money out.
 * `reinvest`: a lot but no leg — the money never left the fund. `payout`: money out with no
 * units (a dividend paid to the bank). `ignore`: neither (stamp duty, STT, reversals).
 */
export type MovementType = "buy" | "sell" | "reinvest" | "payout" | "ignore";

export interface Movement {
  /** `YYYY-MM-DD`. */
  date: string;
  type: MovementType;
  /** A unit count; a leading `-` is ignored, the type gives the direction. */
  units: string;
  /** Paise; the sign is ignored, the type gives the direction. */
  amount: Paise;
  description?: string;
}

export interface HistoryLeg {
  kind: TransactionKind;
  date: string;
  amount: Paise;
  description?: string;
}

export interface HistoryInput {
  movements: readonly Movement[];
  /** The units the statement says are held at its end. */
  closingUnits: string;
  /** The units held at the statement's start; lots need `0` (a statement from inception). */
  openingUnits?: string;
}

export interface History {
  /** The lots still held, oldest first; absent unless `reconciled`. */
  lots?: Lot[];
  /** Every movement of money, in replay order. Written even when lots are not. */
  legs: HistoryLeg[];
  reconciled: boolean;
  /** Why lots were not produced, for the review. Empty when `reconciled`. */
  reasons: string[];
  /** Things the review should say even when the lots are good. */
  notes: string[];
}

const MAX_LOTS = 500;
const DESCRIPTION_MAX = 120;
const INCEPTION = "lots need a statement from inception";

const magnitude = (s: string) => s.trim().replace(/^-/, "");

/** Oldest first; same-day movements keep the statement's order (the sort is stable). */
const byDate = (movements: readonly Movement[]): Movement[] =>
  [...movements].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
  );

function legOf(m: Movement, kind: TransactionKind): HistoryLeg | null {
  const amount = Math.abs(m.amount);
  if (!Number.isSafeInteger(amount) || amount < 1) return null;
  const description = m.description?.trim().slice(0, DESCRIPTION_MAX);
  return {
    kind,
    date: m.date,
    amount,
    ...(description ? { description } : {}),
  };
}

/** Replays `movements` into lots and legs, and checks the replay ends at `closingUnits`. */
export function replayHistory(input: HistoryInput): History {
  const legs: HistoryLeg[] = [];
  const reasons: string[] = [];
  const notes: string[] = [];
  let lots: Lot[] = [];
  let lotsOk = true;
  const fail = (reason: string) => {
    lotsOk = false;
    reasons.push(reason);
  };

  const opening = magnitude(input.openingUnits ?? "0");
  if (!isQuantity(opening) || toUnits(opening) !== BigInt(0))
    fail(`The statement opens with ${opening} units; ${INCEPTION}.`);

  for (const m of byDate(input.movements)) {
    const units = magnitude(m.units);
    const moves =
      m.type === "buy" || m.type === "sell" || m.type === "reinvest";
    if (moves && !isQuantity(units)) {
      fail(`Unreadable units "${m.units}" on ${m.date}; ${INCEPTION}.`);
      continue;
    }
    if (m.type === "buy" || m.type === "reinvest") {
      if (lotsOk && toUnits(units) > BigInt(0))
        lots.push({
          quantity: formatUnits(toUnits(units)),
          cost: Math.abs(m.amount),
          acquired: m.date,
        });
      const leg = m.type === "buy" ? legOf(m, "in") : null;
      if (leg) legs.push(leg);
    } else if (m.type === "sell") {
      if (lotsOk) {
        try {
          lots = consumeFifo(lots, formatUnits(toUnits(units))).remaining;
        } catch {
          fail(
            `The sale on ${m.date} sells more units than held; ${INCEPTION}.`,
          );
        }
      }
      const leg = legOf(m, "out");
      if (leg) legs.push(leg);
    } else if (m.type === "payout") {
      const leg = legOf(m, "out");
      if (leg) legs.push(leg);
    }
  }

  const closing = magnitude(input.closingUnits);
  if (lotsOk) {
    const held = sumUnits(lots);
    if (!isQuantity(closing) || held !== toUnits(closing))
      fail(
        `The transactions add up to ${formatUnits(held)} units, the statement closes at ${closing}; ${INCEPTION}.`,
      );
    else if (lots.length > MAX_LOTS)
      fail(
        `${lots.length} lots are more than the ${MAX_LOTS} a holding keeps.`,
      );
  }
  if (!lotsOk) return { legs, reconciled: false, reasons, notes };

  const early = lots.filter((l) => l.acquired <= GRANDFATHER_DATE).length;
  if (early > 0)
    notes.push(
      `${early} lot${early === 1 ? "" : "s"} bought by ${GRANDFATHER_DATE} need the 31 Jan 2018 value added by hand.`,
    );
  return { lots, legs, reconciled: true, reasons, notes };
}

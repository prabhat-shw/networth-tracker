/**
 * Nominee gaps (#31, ADR-0084): assets in net worth with no nominee recorded (#25), largest
 * first, so the money a family would struggle to claim leads. Pure; money is integer paise.
 */
import type { Paise } from "../money";
import type { AssetKind } from "../records/asset";
import { type Holding, shareBps } from "./shape";

/**
 * Kinds with no registrar to file a nomination with: cash in hand, a wallet, valuables, money
 * owed to you. They never raise an alert; a will covers them, not a nominee.
 */
export const NO_NOMINEE_KINDS: ReadonlySet<AssetKind> = new Set([
  "cash",
  "wallet",
  "valuable",
  "moneyLent",
  "securityDeposit",
  "reimbursement",
]);

/** The list stops here. */
export const MAX_NOMINEE_GAPS = 5;

/** Whether an asset should carry a "No nominee" alert: it holds value and names no one. */
export function lacksNominee(
  a: { kind: AssetKind; includeInNetWorth: boolean; nominees?: unknown[] },
  value: Paise,
  dismissed: ReadonlySet<string> = new Set(),
  id = "",
): boolean {
  return (
    a.includeInNetWorth &&
    value > 0 &&
    !a.nominees?.length &&
    !NO_NOMINEE_KINDS.has(a.kind) &&
    !dismissed.has(id)
  );
}

export interface NomineeGap {
  id: string;
  name: string;
  value: Paise;
  /** Share of total assets, basis points. */
  bps: number;
}

export interface NomineeGaps {
  /** Largest first, at most `MAX_NOMINEE_GAPS`. */
  items: NomineeGap[];
  more: number;
  /** All un-nominated value, the hidden tail included. */
  total: Paise;
  /** How many gaps the user dismissed (still un-nominated). */
  dismissed: number;
}

export function nomineeGaps(
  holdings: readonly Holding[],
  dismissed: ReadonlySet<string> = new Set(),
): NomineeGaps {
  const assets = holdings.reduce((t, h) => t + h.value, 0);
  const all: NomineeGap[] = [];
  let hidden = 0;
  for (const h of holdings) {
    const record = {
      kind: h.kind,
      includeInNetWorth: true,
      ...(h.nominated ? { nominees: [h.nominated] } : {}),
    };
    if (!lacksNominee(record, h.value)) continue;
    if (dismissed.has(h.id)) {
      hidden++;
      continue;
    }
    all.push({
      id: h.id,
      name: h.name,
      value: h.value,
      bps: shareBps(h.value, assets),
    });
  }
  all.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  return {
    items: all.slice(0, MAX_NOMINEE_GAPS),
    more: Math.max(0, all.length - MAX_NOMINEE_GAPS),
    total: all.reduce((t, g) => t + g.value, 0),
    dismissed: hidden,
  };
}

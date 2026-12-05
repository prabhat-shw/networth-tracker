/**
 * Transaction entry (#198, ADR-0071 §6, ADR-0076): an account's history, and the legs one
 * form entry writes. A transfer is always written and deleted as a pair sharing a
 * `transferId` (ADR-0062), so the form can't leave half of one behind on purpose.
 */
import type { Paise } from "./money";
import type { TransactionData } from "./records/transaction";

export interface Leg {
  id: string;
  data: TransactionData;
}

/** What the form edits: a plain leg, or the side of a transfer seen from this account. */
export type EntryKind = "in" | "out" | "transferOut" | "transferIn";

export interface EntryDraft {
  kind: EntryKind;
  accountId: string;
  /** The other account of a transfer. */
  otherAccountId?: string;
  amount: Paise;
  date: string;
  description?: string;
}

export type EntryProblem = "noOtherAccount" | "sameAccount";

export type EntryPlan =
  | { ok: true; save: Leg[]; remove: string[] }
  | { ok: false; problem: EntryProblem };

/** This account's legs, newest first; same-day legs keep a stable order by id. */
export function accountHistory(legs: readonly Leg[], accountId: string): Leg[] {
  return legs
    .filter((l) => l.data.accountId === accountId)
    .sort((a, b) =>
      a.data.date === b.data.date
        ? a.id.localeCompare(b.id)
        : b.data.date.localeCompare(a.data.date),
    );
}

/** The other leg of a transfer, if it is here (it may be unsynced or deleted). */
export function counterpart(legs: readonly Leg[], leg: Leg): Leg | undefined {
  const t = leg.data.transferId;
  return t === undefined
    ? undefined
    : legs.find((l) => l.id !== leg.id && l.data.transferId === t);
}

/** The form's starting point for a stored leg. */
export function draftOf(leg: Leg, other: Leg | undefined): EntryDraft {
  const { kind, accountId, amount, date, description, transferId } = leg.data;
  return {
    kind:
      transferId === undefined
        ? kind
        : kind === "out"
          ? "transferOut"
          : "transferIn",
    accountId,
    otherAccountId: other?.data.accountId,
    amount,
    date,
    description,
  };
}

/**
 * The writes for one entry. Editing keeps both legs' ids and the `transferId`; turning a
 * transfer into a plain leg removes the other side. Fields the form doesn't show (`notes`)
 * are kept.
 */
export function planEntry(
  draft: EntryDraft,
  existing: { leg?: Leg; other?: Leg },
  newId: () => string,
): EntryPlan {
  const { leg, other } = existing;
  const common = {
    amount: draft.amount,
    date: draft.date,
    ...(draft.description ? { description: draft.description } : {}),
  };
  const mine = (data: Omit<TransactionData, "notes">): Leg => ({
    id: leg?.id ?? newId(),
    data: leg?.data.notes ? { ...data, notes: leg.data.notes } : data,
  });
  if (draft.kind === "in" || draft.kind === "out")
    return {
      ok: true,
      save: [mine({ kind: draft.kind, accountId: draft.accountId, ...common })],
      remove: other ? [other.id] : [],
    };
  const to = draft.otherAccountId;
  if (!to) return { ok: false, problem: "noOtherAccount" };
  if (to === draft.accountId) return { ok: false, problem: "sameAccount" };
  const transferId = leg?.data.transferId ?? newId();
  const outward = draft.kind === "transferOut";
  return {
    ok: true,
    save: [
      mine({
        kind: outward ? "out" : "in",
        accountId: draft.accountId,
        transferId,
        ...common,
      }),
      {
        id: other?.id ?? newId(),
        data: {
          ...(other?.data.notes ? { notes: other.data.notes } : {}),
          kind: outward ? "in" : "out",
          accountId: to,
          transferId,
          ...common,
        },
      },
    ],
    remove: [],
  };
}

/** Deleting a leg deletes its transfer's other side too. */
export function legsToDelete(legs: readonly Leg[], leg: Leg): string[] {
  const other = counterpart(legs, leg);
  return other ? [leg.id, other.id] : [leg.id];
}

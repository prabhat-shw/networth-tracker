/**
 * The succession editor's pure side (ADR-0097 §4, #247): a form draft to and from the record,
 * the author's own packet, and the two chips. The draft is plain strings, as typed; empty
 * fields and blank contact rows are dropped on save, since the record keeps no empty text.
 */

import type {
  SuccessionContact,
  SuccessionData,
} from "@/domain/records/succession";
import type { Entry } from "@/domain/records/typed";

export interface ContactDraft {
  name: string;
  role: string;
  phone: string;
  note: string;
}

export interface SuccessionDraft {
  whereThings: string;
  whatToDo: string;
  contacts: ContactDraft[];
}

export const blankContact = (): ContactDraft => ({
  name: "",
  role: "",
  phone: "",
  note: "",
});

export function draftOf(data?: SuccessionData): SuccessionDraft {
  return {
    whereThings: data?.whereThings ?? "",
    whatToDo: data?.whatToDo ?? "",
    contacts: (data?.contacts ?? []).map((c) => ({
      name: c.name,
      role: c.role ?? "",
      phone: c.phone ?? "",
      note: c.note ?? "",
    })),
  };
}

const filled = (s: string) => {
  const t = s.trim();
  return t === "" ? undefined : t;
};

const isBlank = (c: ContactDraft) =>
  !filled(c.name) && !filled(c.role) && !filled(c.phone) && !filled(c.note);

export type DraftProblem = "empty" | "contact-without-name";

/** Why the draft can't be saved yet, or null. Size limits are left to the schema. */
export function draftProblem(draft: SuccessionDraft): DraftProblem | null {
  const contacts = draft.contacts.filter((c) => !isBlank(c));
  if (contacts.some((c) => !filled(c.name))) return "contact-without-name";
  if (!filled(draft.whereThings) && !filled(draft.whatToDo) && !contacts.length)
    return "empty";
  return null;
}

/** The record to save: reviewed today, the last print date kept. */
export function packetOf(
  draft: SuccessionDraft,
  memberId: string,
  today: string,
  printedOn?: string,
): SuccessionData {
  const contacts: SuccessionContact[] = draft.contacts
    .filter((c) => !isBlank(c))
    .map((c) => ({
      name: c.name.trim(),
      role: filled(c.role),
      phone: filled(c.phone),
      note: filled(c.note),
    }));
  return {
    memberId,
    whereThings: filled(draft.whereThings),
    whatToDo: filled(draft.whatToDo),
    contacts,
    reviewedOn: today,
    printedOn,
  };
}

type Ok = Entry<SuccessionData> & {
  result: { status: "ok"; value: SuccessionData };
};
const isOk = (e: Entry<SuccessionData>): e is Ok => e.result.status === "ok";

/** One readable packet per author, the latest saved; authors in a stable order. */
export function packetsByAuthor(entries: readonly Entry<SuccessionData>[]) {
  const latest = new Map<string, Ok>();
  for (const e of entries.filter(isOk)) {
    const id = e.result.value.memberId;
    const seen = latest.get(id);
    if (!seen || seen.modifiedAt < e.modifiedAt) latest.set(id, e);
  }
  return latest;
}

/** Whole calendar months from `from` to `to` (ISO dates). */
export function monthsBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}

/** Months after which a packet reads as due for review. */
export const REVIEW_MONTHS = 12;

export interface PacketChips {
  /** Set once the packet is `REVIEW_MONTHS` or more old. */
  reviewedMonthsAgo?: number;
  editedSincePrint: boolean;
}

export function chipsOf(data: SuccessionData, today: string): PacketChips {
  const months = monthsBetween(data.reviewedOn, today);
  return {
    reviewedMonthsAgo: months >= REVIEW_MONTHS ? months : undefined,
    editedSincePrint:
      data.printedOn !== undefined && data.reviewedOn > data.printedOn,
  };
}

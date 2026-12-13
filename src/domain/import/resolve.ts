/**
 * Imported drafts → record data (ADR-0090). A draft names its owners and goal as written
 * in the file; this step matches them to the household's members and goals. A name that
 * matches nobody, or more than one, is asked about in the review step — never guessed —
 * and the review's answers come back in through `Answers`. A `prepareWrite` dry run then
 * gives each row the schema's own reasons (a too-long code, a field the kind can't take).
 * Pure: shared by the interim spreadsheet (#190) and M6's statement imports.
 */
import type { Paise } from "@/domain/money";
import type { AssetData, AssetKind } from "@/domain/records/asset";
import { FULL_BPS } from "@/domain/records/common";
import type { LiabilityData, LiabilityKind } from "@/domain/records/liability";
import { InvalidRecordError, prepareWrite } from "@/domain/records/typed";
import type { History } from "./history";

/** What a parser hands over; the interim `HoldingDraft` satisfies it. */
export type ImportDraft = (
  | { type: "asset"; kind: AssetKind }
  | { type: "liability"; kind: LiabilityKind }
) & {
  name: string;
  value: Paise;
  asOf: string;
  /** Names as written; `Me` is whoever is importing (ADR-0088). */
  owners: readonly { name: string; shareBps: number }[];
  goal?: string;
  notes?: string;
  fields: Record<string, unknown>;
  /** Field keys set to a default rather than read from the file. */
  defaulted: readonly string[];
  /** Required field keys the file had no value for. */
  missing: readonly string[];
  /** A statement's replayed transactions (ADR-0103): its lots are already in `fields`;
   * the review adds only the legs the account doesn't have (ADR-0106). */
  history?: History;
};

export interface Household {
  /** The importing member: what `Me` means. */
  me: string;
  /** Every member, the importer included (#288); `name` only once they saved a profile.
   * A member without a name is never matched by name, only picked when asked. */
  members: readonly { memberId: string; name?: string }[];
  goals: readonly { id: string; name: string }[];
}

/** The review step's answers, keyed by the name as written (any case or spacing). */
export interface Answers {
  owners?: Readonly<Record<string, string>>;
  /** An existing goal's id, or the id of the goal the review just created. */
  goals?: Readonly<Record<string, string>>;
}

export type Match =
  | { status: "matched"; id: string }
  /** Nobody by that name: ask who it is (owners) or offer a new goal (goals). */
  | { status: "unknown" }
  /** More than one by that name: ask which. */
  | { status: "ambiguous"; ids: string[] };

export type ImportType = ImportDraft["type"];
export type ImportData = AssetData | LiabilityData;

export interface Resolved {
  type: ImportType;
  /** Record data; owner/goal ids are placeholders until `ready`. */
  data: ImportData;
  owners: { name: string; match: Match }[];
  goal?: { name: string; match: Match };
  /** Keys the file filled in: an update overwrites only these (dedupe). */
  filled: string[];
  /** The dry run's reasons (paths and rules, never values), beyond `missing`. */
  issues: string[];
  /** Required fields still to ask for. */
  missing: string[];
  /** Every name matched, nothing missing, and the dry run passed. */
  ready: boolean;
}

/** The `Me` of a blank or self-named `Owners` cell (ADR-0088). */
const ME = "me";

/** Names compare by letters, any case or spacing; nothing fuzzier (never guess). */
export const sameName = (s: string) =>
  s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

/** Well-formed ids that are nobody's, so a dry run can check everything else. */
const placeholder = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

function answerFor(
  answers: Readonly<Record<string, string>> | undefined,
  name: string,
): string | undefined {
  for (const [k, v] of Object.entries(answers ?? {}))
    if (sameName(k) === sameName(name)) return v;
  return undefined;
}

function match(
  name: string,
  candidates: readonly { id: string; name?: string }[],
  answer: string | undefined,
): Match {
  if (answer && candidates.some((c) => c.id === answer))
    return { status: "matched", id: answer };
  const ids = candidates
    .filter((c) => c.name !== undefined && sameName(c.name) === sameName(name))
    .map((c) => c.id);
  if (ids.length === 1) return { status: "matched", id: ids[0] };
  return ids.length ? { status: "ambiguous", ids } : { status: "unknown" };
}

/** Runs `prepareWrite` without writing: the schema's reasons, or none. */
export function dryRun(type: ImportType, data: ImportData): string[] {
  try {
    prepareWrite(type, data as never);
    return [];
  } catch (e) {
    if (e instanceof InvalidRecordError) return e.issues;
    throw e;
  }
}

export function resolveDraft(
  draft: ImportDraft,
  household: Household,
  answers: Answers = {},
): Resolved {
  const people = household.members.map((m) => ({
    id: m.memberId,
    name: m.name,
  }));
  const owners = draft.owners.map((o) => ({
    name: o.name,
    match:
      sameName(o.name) === ME && !answerFor(answers.owners, o.name)
        ? ({ status: "matched", id: household.me } as Match)
        : match(o.name, people, answerFor(answers.owners, o.name)),
  }));
  // A goal the review just created isn't in `household.goals` yet: trust its answer.
  const goalAnswer =
    draft.goal === undefined ? undefined : answerFor(answers.goals, draft.goal);
  const goal =
    draft.goal === undefined
      ? undefined
      : {
          name: draft.goal,
          match: goalAnswer
            ? ({ status: "matched", id: goalAnswer } as Match)
            : match(draft.goal, household.goals, undefined),
        };

  let n = 0;
  const idOf = (m: Match) => (m.status === "matched" ? m.id : placeholder(++n));
  const data: Record<string, unknown> = {
    includeInNetWorth: true,
    tags: [],
    ...draft.fields,
    kind: draft.kind,
    name: draft.name,
    value: draft.value,
    asOf: draft.asOf,
    owners: draft.owners.map((o, i) => ({
      memberId: idOf(owners[i].match),
      shareBps: o.shareBps,
    })),
    allocations: goal
      ? [{ goalId: idOf(goal.match), mode: "percent", bps: FULL_BPS }]
      : [],
    ...(draft.notes ? { notes: draft.notes } : {}),
  };

  const missing = [...draft.missing];
  const issues = dryRun(draft.type, data as unknown as ImportData).filter(
    (i) => !missing.includes(i.split(/[.:]/)[0]),
  );
  const defaulted = new Set(draft.defaulted);
  const filled = [
    "value",
    "asOf",
    ...Object.keys(draft.fields).filter((k) => !defaulted.has(k)),
    ...(draft.notes ? ["notes"] : []),
  ];
  const matched = (m: Match) => m.status === "matched";
  return {
    type: draft.type,
    data: data as unknown as ImportData,
    owners,
    ...(goal ? { goal } : {}),
    filled,
    issues,
    missing,
    ready:
      owners.every((o) => matched(o.match)) &&
      (!goal || matched(goal.match)) &&
      !issues.length &&
      !missing.length,
  };
}

/**
 * The import review step (ADR-0092): parsed rows + the household + the user's choices →
 * what each row would do, what is still to answer, and the writes once confirmed. Pure and
 * recomputed on every choice, so nothing is written until the review is confirmed. Names
 * are asked about once each (every row naming them shares the answer), never guessed.
 */
import type { TypedRecords } from "@/domain/records/typed";
import { type Existing, type Plan, planImport } from "./dedupe";
import type { HistoryLeg } from "./history";
import { newLegs } from "./legs";
import {
  type Household,
  type ImportData,
  type ImportDraft,
  type ImportType,
  type Match,
  type Resolved,
  resolveDraft,
  sameName,
} from "./resolve";

/** A parser's row; the interim `HoldingRow` satisfies it. */
export type ImportRow =
  | { row: number; status: "draft"; draft: ImportDraft }
  | { row: number; status: "skipped" | "unmapped"; reasons: string[] };

/** What to do with a goal name that matched no goal, or several. */
export type GoalChoice =
  | { kind: "existing"; id: string }
  | { kind: "new" }
  | { kind: "none" };

export interface Choices {
  /** Owner name (as written) → member id. */
  owners: Readonly<Record<string, string>>;
  /** Goal name (as written) → choice; an unknown name defaults to a new goal. */
  goals: Readonly<Record<string, GoalChoice>>;
  /** Sheet row numbers the user chose not to import. */
  skip: readonly number[];
  /** Sheet row → which existing record it updates (`new` creates one instead). */
  pick: Readonly<Record<number, string>>;
}

export const NO_CHOICES: Choices = {
  owners: {},
  goals: {},
  skip: [],
  pick: {},
};

export interface DraftState {
  row: number;
  status: "draft";
  draft: ImportDraft;
  resolved: Resolved;
  /** Absent when the user skipped the row. */
  plan?: Plan;
  /** Why the row can't be imported yet, beyond `resolved.missing` (shown by field). */
  blockers: string[];
  /** The existing records it matched when there were several (the user picks one). */
  candidates?: string[];
  include: boolean;
  /** The statement's legs the account doesn't have yet (ADR-0106); empty without `history`. */
  legs: HistoryLeg[];
}

export type RowState = Exclude<ImportRow, { status: "draft" }> | DraftState;

export interface Question {
  name: string;
  match: Exclude<Match, { status: "matched" }>;
}

export interface Review {
  rows: RowState[];
  owners: Question[];
  goals: Question[];
  /** Goal names to create first, for the included rows. */
  newGoals: string[];
}

export interface Write {
  /** The import row it comes from: a created record's legs find its id by this. */
  row: number;
  type: ImportType;
  data: ImportData;
  /** Set for an update: the stored record's id. */
  id?: string;
}

/**
 * The household for the review (ADR-0090's `Household`): the importer, every member in
 * `memberIds` (the household's list, when loaded) and every member with a profile, named
 * from their profile where they saved one (#288); plus the readable goal names.
 */
export function householdOf(
  typed: TypedRecords,
  me: string,
  memberIds: readonly string[] = [],
): Household {
  const ids = new Set([
    ...(me ? [me] : []),
    ...typed.profiles.keys(),
    ...memberIds,
  ]);
  return {
    me,
    members: [...ids].map((memberId) => {
      const name = typed.profiles.get(memberId)?.name;
      return name === undefined ? { memberId } : { memberId, name };
    }),
    goals: typed.goal.flatMap((e) =>
      e.result.status === "ok" ? [{ id: e.id, name: e.result.value.name }] : [],
    ),
  };
}

const lookup = <T>(map: Readonly<Record<string, T>>, name: string) =>
  Object.entries(map).find(([k]) => sameName(k) === sameName(name))?.[1];

/** A well-formed stand-in id for a goal not created yet, one per name. */
const pendingGoalId = (n: number) =>
  `00000000-0000-4000-8000-${(0xfff000000000 + n).toString(16)}`;

function questions(rows: ImportRow[], household: Household) {
  const owners = new Map<string, Question>();
  const goals = new Map<string, Question>();
  for (const r of rows) {
    if (r.status !== "draft") continue;
    const plain = resolveDraft(r.draft, household);
    for (const o of plain.owners)
      if (o.match.status !== "matched" && !owners.has(sameName(o.name)))
        owners.set(sameName(o.name), { name: o.name, match: o.match });
    const g = plain.goal;
    if (g && g.match.status !== "matched" && !goals.has(sameName(g.name)))
      goals.set(sameName(g.name), { name: g.name, match: g.match });
  }
  return { owners: [...owners.values()], goals: [...goals.values()] };
}

/**
 * Builds the review. `goalIds` gives the ids of goals created for `new` choices (by name);
 * without it, stand-in ids let those rows count as ready.
 */
export function review(
  rows: ImportRow[],
  household: Household,
  existing: readonly Existing[],
  choices: Choices,
  goalIds: Readonly<Record<string, string>> = {},
): Review {
  const asked = questions(rows, household);
  const goalAnswers: Record<string, string> = {};
  const dropGoal = new Set<string>();
  asked.goals.forEach((q, i) => {
    const c =
      lookup(choices.goals, q.name) ??
      (q.match.status === "unknown" ? { kind: "new" as const } : undefined);
    if (c?.kind === "existing") goalAnswers[q.name] = c.id;
    if (c?.kind === "new")
      goalAnswers[q.name] = lookup(goalIds, q.name) ?? pendingGoalId(i);
    if (c?.kind === "none") dropGoal.add(sameName(q.name));
  });
  const answers = { owners: choices.owners, goals: goalAnswers };

  const states = rows.map((r) => {
    if (r.status !== "draft") return r;
    const draft =
      r.draft.goal !== undefined && dropGoal.has(sameName(r.draft.goal))
        ? { ...r.draft, goal: undefined }
        : r.draft;
    return { r, resolved: resolveDraft(draft, household, answers) };
  });
  const active = states.flatMap((s) =>
    "resolved" in s && !choices.skip.includes(s.r.row) ? [s] : [],
  );
  const plans = planImport(
    active.map((s) => s.resolved),
    existing,
  );
  const planOf = new Map(active.map((s, i) => [s.r.row, plans[i]] as const));

  const out = states.map((s): RowState => {
    if (!("resolved" in s)) return s;
    const { r, resolved } = s;
    let plan = planOf.get(r.row);
    if (plan?.action === "skip" && plan.reason === "repeat")
      plan = { ...plan, row: active[plan.row ?? 0].r.row };
    const picked = choices.pick[r.row];
    const candidates = plan?.action === "ask" ? plan.ids : undefined;
    if (plan?.action === "ask" && picked) {
      const chosen = existing.find((e) => e.id === picked);
      plan = chosen
        ? planImport([resolved], [chosen])[0]
        : { action: "create" };
    }
    const blockers = plan ? blockersOf(resolved, plan) : [];
    const legs = legsToAdd(r.draft.history?.legs ?? [], plan, existing);
    return {
      row: r.row,
      status: "draft",
      draft: r.draft,
      resolved,
      ...(plan ? { plan } : {}),
      blockers,
      ...(candidates ? { candidates } : {}),
      include:
        !!plan &&
        !blockers.length &&
        (plan.action === "update" ||
          (plan.action === "create" && !resolved.missing.length)),
      legs,
    };
  });

  const newGoals = asked.goals
    .filter((q) => {
      const c = lookup(choices.goals, q.name);
      return c ? c.kind === "new" : q.match.status === "unknown";
    })
    .filter((q) =>
      out.some(
        (s) =>
          s.status === "draft" &&
          s.include &&
          s.plan?.action === "create" &&
          s.draft.goal !== undefined &&
          sameName(s.draft.goal) === sameName(q.name),
      ),
    )
    .map((q) => q.name);
  return { rows: out, owners: asked.owners, goals: asked.goals, newGoals };
}

function blockersOf(resolved: Resolved, plan: Plan): string[] {
  // An update keeps the app's owners, goals and other fields: only its own dry run counts.
  if (plan.action === "update") return plan.issues;
  if (plan.action === "ask") return ["Matches several records: pick one"];
  if (plan.action === "skip") return [];
  const out: string[] = [];
  for (const o of resolved.owners)
    if (o.match.status !== "matched") out.push(`Who is "${o.name}"?`);
  if (resolved.goal && resolved.goal.match.status !== "matched")
    out.push(`Which goal is "${resolved.goal.name}"?`);
  out.push(...resolved.issues);
  return out;
}

/** Every leg for a new record; for a matched one, only the legs it doesn't have. */
function legsToAdd(
  legs: readonly HistoryLeg[],
  plan: Plan | undefined,
  existing: readonly Existing[],
): HistoryLeg[] {
  if (!legs.length || !plan) return [];
  if (plan.action === "create") return [...legs];
  const id =
    plan.action === "update" || plan.action === "skip" ? plan.id : undefined;
  const account = id ? existing.find((e) => e.id === id) : undefined;
  return account ? newLegs(account.legs ?? [], legs, account.id) : [];
}

export interface LegWrite {
  /** The import row: a created record's id comes from its record write. */
  row: number;
  /** The existing record the legs go on; absent when the row creates it. */
  id?: string;
  legs: HistoryLeg[];
}

/**
 * The legs to add for a confirmed review, in sheet order: on rows written, and on rows
 * whose record is already up to date (or newer) but lacks some legs. Never edits a leg.
 */
export function legWritesOf(r: Review): LegWrite[] {
  return r.rows.flatMap((s): LegWrite[] => {
    if (s.status !== "draft" || !s.plan || !s.legs.length) return [];
    const p = s.plan;
    if (p.action === "skip" && p.reason !== "repeat" && p.id)
      return [{ row: s.row, id: p.id, legs: s.legs }];
    if (!s.include) return [];
    if (p.action === "update") return [{ row: s.row, id: p.id, legs: s.legs }];
    return p.action === "create" ? [{ row: s.row, legs: s.legs }] : [];
  });
}

/** The writes for a confirmed review: creates and updates, in sheet order. */
export function writesOf(r: Review): Write[] {
  return r.rows.flatMap((s): Write[] => {
    if (s.status !== "draft" || !s.include || !s.plan) return [];
    if (s.plan.action === "update")
      return [
        { row: s.row, type: s.resolved.type, data: s.plan.data, id: s.plan.id },
      ];
    return [{ row: s.row, type: s.resolved.type, data: s.resolved.data }];
  });
}

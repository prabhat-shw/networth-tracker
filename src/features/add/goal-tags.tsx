"use client";

import { autoTags, rulesOf } from "@/domain/goals/auto-tag";
import type { AutoTagRule } from "@/domain/records/goal";
import { bpsToPercent } from "./kinds";

const field =
  "rounded-md border border-neutral-300 px-2 py-1 dark:border-neutral-700";

export interface Tag {
  goalId: string;
  /** Percent of the record's value as typed; read with `parsePercent` on save. */
  input: string;
}

/**
 * The tags the goals' auto-tag rules propose for a new, untagged record of this kind
 * (ADR-0075), as form rows. `instrument` is the form's, which may not be filled in yet.
 */
export function ruleTags(
  kind: string,
  instrument: unknown,
  goals: readonly {
    id: string;
    data: { priority: number; autoTag?: AutoTagRule };
  }[],
): Tag[] {
  const code = (instrument as { code?: unknown } | undefined)?.code;
  const tags = autoTags(
    {
      kind,
      instrument: typeof code === "string" ? { code } : undefined,
      allocations: [],
    },
    rulesOf(goals),
  );
  return (tags ?? []).flatMap((a) =>
    a.mode === "percent"
      ? [{ goalId: a.goalId, input: bpsToPercent(a.bps) }]
      : [],
  );
}

/**
 * "Tag to goal (optional)" (UX §4.2): earmark a percent of this record for one or more goals.
 * Fixed amounts are set in the allocation editor. `fromRules`: the rows were pre-filled by
 * auto-tag rules and the member hasn't changed them yet. Hidden with no goals.
 */
export function GoalTags({
  goals,
  tags,
  fromRules = false,
  onChange,
}: {
  goals: readonly { id: string; name: string }[];
  tags: readonly Tag[];
  fromRules?: boolean;
  onChange: (next: Tag[]) => void;
}) {
  if (goals.length === 0) return null;
  const nameOf = (id: string) => goals.find((g) => g.id === id)?.name;
  const unused = goals.filter((g) => !tags.some((t) => t.goalId === g.id));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="font-medium">Tag to goal (optional)</legend>
      {tags.map((t) => (
        <div key={t.goalId} className="flex items-center gap-2">
          <span className="flex-1">{nameOf(t.goalId)}</span>
          <input
            aria-label={`Share for ${nameOf(t.goalId)}`}
            inputMode="decimal"
            value={t.input}
            onChange={(e) =>
              onChange(
                tags.map((x) =>
                  x.goalId === t.goalId ? { ...x, input: e.target.value } : x,
                ),
              )
            }
            className={`${field} w-16 text-right`}
          />
          %
          <button
            type="button"
            aria-label={`Untag ${nameOf(t.goalId)}`}
            onClick={() => onChange(tags.filter((x) => x.goalId !== t.goalId))}
          >
            ✕
          </button>
        </div>
      ))}
      {fromRules && (
        <p className="text-xs text-neutral-500">
          Pre-filled by your goal rules. Change or remove it here.
        </p>
      )}
      {unused.length > 0 && (
        <select
          aria-label="Tag to goal"
          value=""
          onChange={(e) =>
            e.target.value &&
            onChange([...tags, { goalId: e.target.value, input: "100" }])
          }
          className={field}
        >
          <option value="">+ Tag to a goal</option>
          {unused.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      )}
    </fieldset>
  );
}

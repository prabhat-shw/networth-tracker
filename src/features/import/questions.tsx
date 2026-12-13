"use client";

import { useId } from "react";
import type { Household } from "@/domain/import/resolve";
import type { Choices, GoalChoice, Question } from "@/domain/import/review";
import type { NewGoalInput } from "./use-import-writer";

const field =
  "rounded-md border border-neutral-300 px-2 py-1 dark:border-neutral-700";

/**
 * The names the file uses that match nobody, or more than one (ADR-0090): each is asked
 * once, and every row naming it takes the answer. A goal nobody has is offered as new.
 */
export function Questions({
  owners,
  goals,
  household,
  choices,
  onChoices,
  goalInputs,
  onGoalInput,
}: {
  owners: Question[];
  goals: Question[];
  household: Household;
  choices: Choices;
  onChoices: (next: Choices) => void;
  goalInputs: Readonly<Record<string, NewGoalInput>>;
  onGoalInput: (name: string, input: NewGoalInput) => void;
}) {
  if (!owners.length && !goals.length) return null;
  // Members who haven't saved a name (#288): the importer is "Me", the others numbered.
  const unnamed = household.members.filter(
    (m) => m.name === undefined && m.memberId !== household.me,
  );
  const memberName = (id: string) => {
    const name = household.members.find((m) => m.memberId === id)?.name;
    if (name !== undefined) return name;
    if (id === household.me) return "Me";
    const n = unnamed.findIndex((m) => m.memberId === id);
    return unnamed.length > 1 ? `A member (${n + 1})` : "A member";
  };
  return (
    <section aria-labelledby="import-questions" className="flex flex-col gap-3">
      <h2 id="import-questions" className="text-lg font-semibold">
        Names to confirm
      </h2>
      <p className="text-sm text-neutral-500">
        These names in the file don't match exactly one member or goal. Rows
        that use them wait until you answer.
      </p>
      {owners.map((q) => (
        <Pick
          key={`o:${q.name}`}
          label={`Who is “${q.name}”?`}
          value={choices.owners[q.name] ?? ""}
          options={[
            ["", "Choose a member…"],
            ...(q.match.status === "ambiguous"
              ? q.match.ids
              : household.members.map((m) => m.memberId)
            ).map((id) => [id, memberName(id)] as const),
          ]}
          onChange={(id) =>
            onChoices({
              ...choices,
              owners: { ...choices.owners, [q.name]: id },
            })
          }
        />
      ))}
      {goals.map((q) => {
        const c = choiceOf(choices, q);
        const ids =
          q.match.status === "ambiguous"
            ? q.match.ids
            : household.goals.map((g) => g.id);
        return (
          <div key={`g:${q.name}`} className="flex flex-col gap-2">
            <Pick
              label={`Goal “${q.name}”`}
              value={c ? (c.kind === "existing" ? c.id : c.kind) : ""}
              options={[
                ...(q.match.status === "ambiguous"
                  ? [["", "Choose a goal…"] as const]
                  : []),
                ["new", "Create it as a new goal"],
                ...ids.map((id, i) => {
                  const name = household.goals.find((g) => g.id === id)?.name;
                  const n = q.match.status === "ambiguous" ? ` (${i + 1})` : "";
                  return [id, `Earmark to ${name}${n}`] as const;
                }),
                ["none", "Don't earmark to a goal"],
              ]}
              onChange={(v) =>
                onChoices({
                  ...choices,
                  goals: {
                    ...choices.goals,
                    [q.name]:
                      v === "new" || v === "none"
                        ? { kind: v }
                        : { kind: "existing", id: v },
                  },
                })
              }
            />
            {c?.kind === "new" && (
              <NewGoal
                name={q.name}
                input={goalInputs[q.name] ?? { target: "", date: "" }}
                onInput={(input) => onGoalInput(q.name, input)}
              />
            )}
          </div>
        );
      })}
    </section>
  );
}

/** The goal choice in force: the user's, else a new goal for a name nobody has. */
export function choiceOf(c: Choices, q: Question): GoalChoice | undefined {
  return (
    c.goals[q.name] ??
    (q.match.status === "unknown" ? { kind: "new" } : undefined)
  );
}

function Pick({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={field}
      >
        {options.map(([v, text]) => (
          <option key={v || "none-chosen"} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

function NewGoal({
  name,
  input,
  onInput,
}: {
  name: string;
  input: NewGoalInput;
  onInput: (input: NewGoalInput) => void;
}) {
  const id = useId();
  return (
    <fieldset className="ml-3 flex flex-wrap gap-3 border-l-2 border-neutral-300 pl-3 text-sm dark:border-neutral-700">
      <legend className="sr-only">New goal {name}</legend>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-t`}>Target amount ₹ (today's rupees)</label>
        <input
          id={`${id}-t`}
          inputMode="decimal"
          autoComplete="off"
          value={input.target}
          onChange={(e) => onInput({ ...input, target: e.target.value })}
          className={field}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-d`}>Target date</label>
        <input
          id={`${id}-d`}
          type="date"
          value={input.date}
          onChange={(e) => onInput({ ...input, date: e.target.value })}
          className={field}
        />
      </div>
      <p className="basis-full text-neutral-500">
        Fine-tune inflation, returns and priority on Goals after importing.
      </p>
    </fieldset>
  );
}

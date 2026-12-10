"use client";

import { useId } from "react";
import type { Existing, Plan } from "@/domain/import/dedupe";
import type { Choices, DraftState, Review } from "@/domain/import/review";
import { formatINR } from "@/domain/money";
import { ASSET_LABEL, LIABILITY_LABEL } from "@/domain/records/kind-labels";
import { KIND_FIELDS } from "@/features/add/field-specs";
import type { Source } from "./statement";

type Kind = DraftState["draft"]["kind"];

const kindLabel = (d: DraftState["draft"]) =>
  d.type === "asset" ? ASSET_LABEL[d.kind] : LIABILITY_LABEL[d.kind];

const fieldOf = (kind: Kind, key: string) =>
  KIND_FIELDS[kind].find((f) => f.key === key);
const label = (kind: Kind, key: string) => fieldOf(kind, key)?.label ?? key;

/** A defaulted field and the value it took, as the form would show it. */
function defaultText(d: DraftState["draft"], key: string): string {
  const f = fieldOf(d.kind, key);
  const v = d.fields[key];
  if (f?.input === "select")
    return `${f.label}: ${f.options.find(([o]) => o === v)?.[1] ?? String(v)}`;
  if (f?.input === "switch") return `${f.label}: ${v ? "yes" : "no"}`;
  if (key === "instrument" && v && typeof v === "object" && "source" in v)
    return `${label(d.kind, key)}: ${String(v.source).toUpperCase()}`;
  return label(d.kind, key);
}

function planText(plan: Plan | undefined): string {
  if (!plan) return "Skipped";
  switch (plan.action) {
    case "create":
      return "New";
    case "update":
      return "Updates an existing record";
    case "ask":
      return "Matches several records";
    case "skip":
      if (plan.reason === "repeat") return `Same as row ${plan.row}`;
      if (plan.reason === "older") return "Skipped: the app's value is newer";
      return "Already up to date";
  }
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The interim template's sample rows (ADR-0088): counted, not listed. */
const isExample = (r: Review["rows"][number]) =>
  r.status === "skipped" && r.reasons.includes("Example row");

const chip = (tone: "ok" | "warn" | "muted") =>
  `rounded px-1.5 py-0.5 text-xs ${
    tone === "ok"
      ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100"
      : tone === "warn"
        ? "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100"
        : "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
  }`;

/** Every row of the file with what importing would do to it, and why not when it can't. */
export function ReviewRows({
  review,
  existing,
  choices,
  onChoices,
  source = "spreadsheet",
}: {
  review: Review;
  existing: readonly Existing[];
  choices: Choices;
  onChoices: (next: Choices) => void;
  /** Where the rows came from: a spreadsheet row can be fixed, a statement's can't. */
  source?: Source;
}) {
  const examples = review.rows.filter(isExample).length;
  const shown = review.rows.filter((r) => !isExample(r));
  const toggle = (row: number) =>
    onChoices({
      ...choices,
      skip: choices.skip.includes(row)
        ? choices.skip.filter((r) => r !== row)
        : [...choices.skip, row],
    });
  return (
    <section aria-labelledby="import-rows" className="flex flex-col gap-2">
      <h2 id="import-rows" className="text-lg font-semibold">
        Rows
      </h2>
      {examples > 0 && (
        <p className="text-sm text-neutral-500">
          {examples === 1
            ? "1 example row is left out."
            : `${examples} example rows are left out.`}
        </p>
      )}
      <ul className="flex flex-col divide-y divide-neutral-200 dark:divide-neutral-800">
        {shown.map((r) =>
          r.status === "draft" ? (
            <DraftRow
              key={r.row}
              state={r}
              existing={existing}
              skipped={choices.skip.includes(r.row)}
              onToggle={() => toggle(r.row)}
              pick={choices.pick[r.row] ?? ""}
              onPick={(id) =>
                onChoices({
                  ...choices,
                  pick: { ...choices.pick, [r.row]: id },
                })
              }
            />
          ) : r.status === "skipped" ? (
            <li key={r.row} className="flex flex-col gap-1 py-2 text-sm">
              <p>
                <span className="text-neutral-500">Row {r.row}</span>{" "}
                <span className={chip("muted")}>Left out</span>{" "}
                <span className="text-neutral-500">{r.reasons.join(" ")}</span>
              </p>
            </li>
          ) : (
            <li key={r.row} className="flex flex-col gap-1 py-2 text-sm">
              <p>
                <span className="text-neutral-500">Row {r.row}</span>{" "}
                <span className={chip("warn")}>Can't import</span>
              </p>
              <ul className="list-disc pl-5 text-amber-800 dark:text-amber-200">
                {r.reasons.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
              <p className="text-neutral-500">
                {source === "spreadsheet"
                  ? "Fix it in the spreadsheet and choose the file again, or import the rest without it."
                  : "Add it by hand after importing the rest, or choose a newer statement."}
              </p>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

function DraftRow({
  state,
  existing,
  skipped,
  onToggle,
  pick,
  onPick,
}: {
  state: DraftState;
  existing: readonly Existing[];
  skipped: boolean;
  onToggle: () => void;
  pick: string;
  onPick: (id: string) => void;
}) {
  const { draft, plan, blockers, include } = state;
  const pickId = useId();
  const askIds = state.candidates ?? [];
  const tone = include
    ? "ok"
    : skipped || plan?.action === "skip"
      ? "muted"
      : "warn";
  const status = skipped
    ? "Skipped"
    : include || plan?.action === "skip"
      ? planText(plan)
      : "Needs an answer";
  return (
    <li className="flex flex-col gap-1 py-2 text-sm">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-neutral-500">Row {state.row}</span>
        <span className="font-medium">{draft.name}</span>
        <span className="text-neutral-500">
          {kindLabel(draft)} · {formatINR(draft.value)}
        </span>
        <span className={chip(tone)}>{status}</span>
        {!skipped && state.legs.length > 0 && (
          <span className={chip("ok")}>
            {plural(state.legs.length, "new transaction")}
          </span>
        )}
        <button type="button" onClick={onToggle} className="ml-auto underline">
          {skipped ? `Import row ${state.row}` : `Skip row ${state.row}`}
        </button>
      </div>
      {!skipped && askIds.length > 0 && (
        <div className="flex flex-col gap-1">
          <label htmlFor={pickId}>
            Which record does row {state.row} update?
          </label>
          <select
            id={pickId}
            value={pick}
            onChange={(e) => onPick(e.target.value)}
            className="rounded-md border border-neutral-300 px-2 py-1 dark:border-neutral-700"
          >
            <option value="">Choose…</option>
            {askIds.map((id, i) => {
              const e = existing.find((x) => x.id === id);
              return (
                <option key={id} value={id}>
                  {e
                    ? `${e.data.name} (${i + 1}) · ${formatINR(e.data.value)}`
                    : `Record ${i + 1}`}
                </option>
              );
            })}
            <option value="new">Add it as a new record</option>
          </select>
        </div>
      )}
      {!skipped && <Notes state={state} blockers={blockers} />}
    </li>
  );
}

function Notes({ state, blockers }: { state: DraftState; blockers: string[] }) {
  const { draft, resolved, plan } = state;
  const creating = plan?.action === "create";
  const lines = [
    ...blockers.map((b) => ({ tone: "warn", text: b })),
    ...(creating
      ? resolved.missing.map((k) => ({
          tone: "warn",
          text: `Needs ${label(draft.kind, k)}: fill it in the file, or skip the row`,
        }))
      : []),
    ...(creating && draft.defaulted.length
      ? [
          {
            tone: "muted",
            text: `Not in the file, so set to: ${draft.defaulted
              .map((k) => defaultText(draft, k))
              .join("; ")}. Change it after importing if that's wrong.`,
          },
        ]
      : []),
    ...(ignoredOf(draft).length
      ? [
          {
            tone: "muted",
            text: `Not used for a ${kindLabel(draft)}: ${ignoredOf(draft).join(", ")}`,
          },
        ]
      : []),
    ...historyLines(state),
    ...(plan?.action === "update"
      ? [
          {
            tone: "muted",
            text: "Owners and goals stay as they are in the app.",
          },
        ]
      : []),
  ];
  if (!lines.length) return null;
  return (
    <ul className="list-disc pl-5">
      {lines.map((l) => (
        <li
          key={l.text}
          className={
            l.tone === "warn"
              ? "text-amber-800 dark:text-amber-200"
              : "text-neutral-500"
          }
        >
          {l.text}
        </li>
      ))}
    </ul>
  );
}

/** What a statement's history adds to the record, and why it adds no lots (ADR-0103). */
function historyLines(state: DraftState): { tone: string; text: string }[] {
  const h = state.draft.history;
  if (!h || state.plan?.action === "skip") return [];
  if (!h.reconciled)
    return [
      { tone: "warn", text: `No tax lots: ${h.reasons.join(" ")}` },
      ...h.notes.map((text) => ({ tone: "muted", text })),
    ];
  return [
    {
      tone: "muted",
      text: `Tax lots from the statement: ${h.lots?.length ?? 0}${
        state.plan?.action === "update" ? ", replacing the ones in the app" : ""
      }.`,
    },
    ...h.notes.map((text) => ({ tone: "muted", text })),
  ];
}

const ignoredOf = (d: DraftState["draft"]) =>
  (d as { ignored?: readonly string[] }).ignored ?? [];

"use client";

import { type ChangeEvent, useId, useMemo, useState } from "react";
import type {
  ColumnMapping,
  FirstMapping,
} from "@/domain/import/column-mapping";
import { existingOf } from "@/domain/import/dedupe";
import {
  type Choices,
  householdOf,
  type ImportRow,
  legWritesOf,
  NO_CHOICES,
  review,
  writesOf,
} from "@/domain/import/review";
import { today } from "@/features/add/kinds";
import { useHouseholdSync, useUniverses } from "@/features/sync/sync-provider";
import { useTypedRecords } from "@/features/sync/typed-records";
import { ImportDone, plural } from "./import-done";
import { MappingStep, SavedColumns } from "./mapping-step";
import { PasswordStep } from "./password-step";
import { choiceOf, Questions } from "./questions";
import { ImportFileError, readImportFile } from "./read-file";
import { ReviewRows } from "./review";
import { loadMappings } from "./saved-mappings";
import {
  type Parsed,
  type Source,
  statementOf,
  withMapping,
} from "./statement";
import {
  type ImportResult,
  type NewGoalInput,
  newGoalData,
  useImportWriter,
} from "./use-import-writer";

type Step =
  | { at: "pick" }
  | { at: "reading" }
  | { at: "password"; file: File; wrong: boolean; busy: boolean }
  | { at: "mapping"; name: string; rows: string[][]; first: FirstMapping }
  | { at: "review"; rows: ImportRow[]; source: Source }
  | { at: "writing"; rows: ImportRow[]; source: Source }
  | { at: "done"; result: ImportResult };

const NO_ROWS: ImportRow[] = [];

/**
 * Import a CAS statement (PDF), a CSV export or the interim spreadsheet (#190, #262;
 * ADR-0092, ADR-0107). The file is read in a worker on this device and held only in this
 * component's state; nothing is written until the review is confirmed, and then only
 * through the same validated writes as the add form.
 */
export function ImportPage() {
  const sync = useHouseholdSync();
  const typed = useTypedRecords();
  const write = useImportWriter();
  const universes = useUniverses();
  const me = sync?.userId ?? "";
  const household = useMemo(() => householdOf(typed, me), [typed, me]);
  const existing = useMemo(() => existingOf(typed), [typed]);
  const [step, setStep] = useState<Step>({ at: "pick" });
  const [choices, setChoices] = useState<Choices>(NO_CHOICES);
  const [goalInputs, setGoalInputs] = useState<Record<string, NewGoalInput>>(
    {},
  );
  const [error, setError] = useState("");
  const inputId = useId();

  const rows =
    step.at === "review" || step.at === "writing" ? step.rows : NO_ROWS;
  const plan = useMemo(
    () => review(rows, household, existing, choices),
    [rows, household, existing, choices],
  );

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await load(file);
  }

  /** Reads `file` (with a PDF's `password`, sent once and not kept) into the review. */
  async function load(file: File, password?: string) {
    setError("");
    setStep(
      password === undefined
        ? { at: "reading" }
        : { at: "password", file, wrong: false, busy: true },
    );
    try {
      const next = withMapping(
        await readImportFile(file, today(), password),
        loadMappings(),
      );
      if ("ask" in next)
        setStep({ at: "mapping", name: file.name, ...next, first: next.ask });
      else show(next.parsed);
    } catch (err) {
      if (err instanceof ImportFileError && err.password) {
        setStep({
          at: "password",
          file,
          wrong: err.password === "wrong-password",
          busy: false,
        });
        return;
      }
      setError(
        err instanceof ImportFileError
          ? err.message
          : "This file couldn't be read.",
      );
      setStep({ at: "pick" });
    }
  }

  function show(parsed: Parsed) {
    const read = statementOf(parsed, universes, today());
    if (!read.ok) {
      setError(read.error);
      setStep({ at: "pick" });
      return;
    }
    setChoices(NO_CHOICES);
    setGoalInputs({});
    setStep({ at: "review", rows: read.rows, source: read.source });
  }

  const mapped = (rows: string[][]) => (mapping: ColumnMapping) =>
    show({ kind: "table", rows, mapping });

  if (!sync) return null;

  if (step.at === "done") return <ImportDone result={step.result} />;

  const writes = writesOf(plan);
  const legs = legWritesOf(plan).reduce((n, w) => n + w.legs.length, 0);
  const goalsReady = plan.newGoals.every((name) =>
    newGoalData(name, me, goalInputs[name]),
  );
  const unansweredGoal = plan.goals.some((q) => !choiceOf(choices, q));

  async function confirm() {
    if (step.at !== "review") return;
    setError("");
    setStep({ at: "writing", rows: step.rows, source: step.source });
    try {
      const result = await write({
        rows: step.rows,
        household,
        existing,
        choices,
        goals: goalInputs,
      });
      setStep({ at: "done", result });
    } catch {
      setError(
        "Some rows weren't saved. Choose the file again: rows already imported are skipped.",
      );
      setStep({ at: "review", rows: step.rows, source: step.source });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2 text-sm">
        <p>
          Bring in a consolidated account statement (CAS PDF from CAMS,
          KFintech, NSDL or CDSL), a CSV export, or the interim net-worth
          spreadsheet (the <strong>Holdings</strong> tab, saved as .xlsx). The
          file is read on this device and never uploaded. You review every row
          before anything is saved; importing the same file again doesn't
          duplicate records.
        </p>
        <label htmlFor={inputId} className="font-medium">
          {step.at === "review" || step.at === "writing"
            ? "Choose a different file"
            : "Choose a file"}
        </label>
        <input
          id={inputId}
          type="file"
          accept=".pdf,.csv,.xlsx,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={pick}
          disabled={
            step.at === "reading" ||
            step.at === "writing" ||
            (step.at === "password" && step.busy)
          }
          className="max-w-full"
        />
        {step.at === "pick" && <SavedColumns />}
        {step.at === "reading" && <p aria-live="polite">Reading the file…</p>}
        {error && (
          <p role="alert" className="text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
      </section>

      {step.at === "password" && (
        <PasswordStep
          fileName={step.file.name}
          wrong={step.wrong}
          busy={step.busy}
          onSubmit={(password) => load(step.file, password)}
          onCancel={() => setStep({ at: "pick" })}
        />
      )}

      {step.at === "mapping" && (
        <MappingStep
          fileName={step.name}
          rows={step.rows}
          first={step.first}
          onDone={mapped(step.rows)}
          onCancel={() => setStep({ at: "pick" })}
        />
      )}

      {(step.at === "review" || step.at === "writing") && (
        <>
          {rows.length === 0 && (
            <p className="text-sm">
              {step.source === "spreadsheet"
                ? "The Holdings tab has no rows to import."
                : "This statement lists no holdings to import."}
            </p>
          )}
          <Questions
            owners={plan.owners}
            goals={plan.goals}
            household={household}
            choices={choices}
            onChoices={setChoices}
            goalInputs={goalInputs}
            onGoalInput={(name, input) =>
              setGoalInputs((g) => ({ ...g, [name]: input }))
            }
          />
          <ReviewRows
            review={plan}
            existing={existing}
            choices={choices}
            onChoices={setChoices}
            source={step.source}
          />
          <section className="flex flex-col gap-2 border-t border-neutral-200 pt-4 dark:border-neutral-800">
            <p className="text-sm">
              {summary(writes.filter((w) => !w.id).length, writes.length, legs)}
              {plan.newGoals.length
                ? ` First creates ${plural(plan.newGoals.length, "goal")}.`
                : ""}
            </p>
            {!goalsReady && (
              <p className="text-sm text-amber-800 dark:text-amber-200">
                Give each new goal a target amount and date.
              </p>
            )}
            {unansweredGoal && (
              <p className="text-sm text-amber-800 dark:text-amber-200">
                Rows with an unanswered goal wait until you choose.
              </p>
            )}
            <button
              type="button"
              onClick={confirm}
              disabled={
                step.at === "writing" || !(writes.length || legs) || !goalsReady
              }
              className="self-start rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
            >
              {step.at === "writing"
                ? "Importing…"
                : writes.length
                  ? `Import ${plural(writes.length, "row")}`
                  : `Add ${plural(legs, "transaction")}`}
            </button>
          </section>
        </>
      )}
    </div>
  );
}

function summary(creates: number, total: number, legs: number): string {
  if (!total && !legs) return "Nothing to import yet.";
  const parts = total
    ? [plural(creates, "new record"), plural(total - creates, "update")]
    : [];
  if (legs) parts.push(plural(legs, "new transaction"));
  return `${parts.join(", ").replace(/, ([^,]*)$/, " and $1")}.`;
}

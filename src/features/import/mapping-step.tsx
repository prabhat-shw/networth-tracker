"use client";

import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import {
  asksDateFormat,
  type ColumnMapping,
  type FirstMapping,
  fieldsOf,
  firstMapping,
  mappingProblems,
  previewRows,
  toSaved,
  withPreset,
} from "@/domain/import/column-mapping";
import {
  HEADER_SCAN_ROWS,
  PRESETS,
  type PresetId,
} from "@/domain/import/mapping";
import { DATE_FORMATS, type DateFormat } from "@/domain/import/statement-cells";
import { MappingPreview } from "./mapping-preview";
import { forgetMappings, loadMappings, saveMapping } from "./saved-mappings";

const FIELD =
  "rounded-md border border-neutral-300 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-900";

/** Column index → spreadsheet letters: 0 → A, 26 → AA. */
function letters(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

const cellsOf = (row: readonly string[] | undefined, n: number) =>
  (row ?? [])
    .filter((c) => c.trim())
    .slice(0, n)
    .join(", ");

/**
 * Asks which column feeds each field of a layout, and the date format, for a CSV or
 * workbook the app doesn't fully recognise (#263, ADR-0108). Three rows preview what would
 * be read. "Use these columns" saves the mapping on this device under the header's key.
 */
export function MappingStep({
  fileName,
  rows,
  first,
  onDone,
  onCancel,
}: {
  fileName: string;
  rows: readonly (readonly string[])[];
  first: FirstMapping;
  onDone: (mapping: ColumnMapping) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [mapping, setMapping] = useState(first.mapping);
  const [savedKey, setSavedKey] = useState(first.savedKey);
  const problems = mappingProblems(mapping);
  const header = rows[mapping.headerRow] ?? [];
  const fields = mapping.preset ? fieldsOf(mapping.preset) : [];

  useEffect(() => heading.current?.focus(), []);

  function setColumn(field: string, value: string) {
    const columns = { ...mapping.columns };
    if (value === "") delete columns[field];
    else columns[field] = Number(value);
    setMapping({ ...mapping, columns });
  }

  function forget() {
    if (savedKey) forgetMappings(savedKey);
    setSavedKey(undefined);
    setMapping(firstMapping(rows, {}).mapping);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const save = toSaved(rows, mapping);
    if (!save) return;
    saveMapping(save.key, save.saved);
    onDone(mapping);
  }

  return (
    <form
      onSubmit={submit}
      aria-labelledby={`${id}-h`}
      className="flex flex-col gap-4 rounded-md border border-neutral-200 p-4 text-sm dark:border-neutral-800"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-h`} ref={heading} tabIndex={-1} className="font-medium">
          Match the columns
        </h2>
        <p>
          {savedKey
            ? "Using the columns you saved for files like "
            : "Tell the app what each column of "}
          <strong className="break-all">{fileName}</strong>
          {savedKey
            ? "."
            : " holds. It's remembered on this device for files with the same columns."}
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Pick
          label="What is this file?"
          strong
          value={mapping.preset ?? ""}
          onPick={(v) =>
            setMapping(withPreset(mapping, (v || null) as PresetId | null))
          }
          options={[
            { value: "", label: "Choose…" },
            ...(Object.keys(PRESETS) as PresetId[]).map((p) => ({
              value: p,
              label: PRESETS[p].label,
            })),
          ]}
        />
        <Pick
          label="Header row"
          strong
          value={String(mapping.headerRow)}
          onPick={(v) =>
            setMapping({ ...mapping, headerRow: Number(v), columns: {} })
          }
          options={rows
            .slice(0, HEADER_SCAN_ROWS)
            .map((row, r) => ({
              value: String(r),
              label: `Row ${r + 1}: ${cellsOf(row, 3)}`,
            }))
            .filter((_, r) => cellsOf(rows[r], 1))}
        />
        {fields.map((f) => (
          <Pick
            key={f.field}
            label={f.required ? f.label : `${f.label} (optional)`}
            value={String(mapping.columns[f.field] ?? "")}
            onPick={(v) => setColumn(f.field, v)}
            options={[
              { value: "", label: f.required ? "Choose…" : "None" },
              ...header.map((cell, c) => ({
                value: String(c),
                label: `${letters(c)} · ${cell.trim() || "(blank)"}`,
              })),
            ]}
          />
        ))}
        {mapping.preset && asksDateFormat(mapping.preset) && (
          <Pick
            label="Date format"
            strong
            value={mapping.dateFormat ?? ""}
            onPick={(v) =>
              setMapping({
                ...mapping,
                dateFormat: (v || undefined) as DateFormat | undefined,
              })
            }
            options={[
              { value: "", label: "Choose…" },
              ...DATE_FORMATS.map((d) => ({ value: d, label: d })),
            ]}
          />
        )}
      </div>

      <MappingPreview
        preview={previewRows(rows, mapping)}
        fields={fields}
        dateFormat={mapping.dateFormat}
      />

      {problems.length > 0 && (
        <ul className="list-disc pl-5 text-amber-800 dark:text-amber-200">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={problems.length > 0}
          className="rounded-md bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
        >
          Use these columns
        </button>
        {savedKey && (
          <button
            type="button"
            onClick={forget}
            className="px-4 py-2 underline"
          >
            Forget these columns
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 underline"
        >
          Choose another file
        </button>
      </div>
    </form>
  );
}

/** A labelled select: an explicit `for`, so its name is the label alone. */
function Pick({
  label,
  strong,
  value,
  onPick,
  options,
}: {
  label: string;
  strong?: boolean;
  value: string;
  onPick: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={strong ? "font-medium" : undefined}>
        {label}
      </label>
      <select
        id={id}
        className={FIELD}
        value={value}
        onChange={(e) => onPick(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** On the pick step: how many layouts this device remembers, and a way to forget them. */
export function SavedColumns() {
  const [count, setCount] = useState(0);
  useEffect(() => setCount(Object.keys(loadMappings()).length), []);
  if (!count) return null;
  return (
    <p className="text-neutral-600 dark:text-neutral-400">
      {count === 1
        ? "1 column layout is saved on this device."
        : `${count} column layouts are saved on this device.`}{" "}
      <button
        type="button"
        className="underline"
        onClick={() => {
          forgetMappings();
          setCount(0);
        }}
      >
        Forget them
      </button>
    </p>
  );
}

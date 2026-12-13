/**
 * Kind-specific fields as data (UX.md §4.2, ADR-0057; the table is `field-specs.ts`): one
 * renderer draws them all, and `readFields` / `fieldInputs` convert between what the form
 * holds (strings and booleans) and the record's typed fields. Amounts, rates and grams
 * are parsed from strings, never through floats.
 */
import { type Paise, ungroup } from "@/domain/money";
import { readQuantity } from "@/domain/units";
import { bpsToPercent, parsePercent, parseRupees } from "./kinds";

export type Option = readonly [value: string | number, label: string];

export type FieldSpec = {
  /** `group.part` keys fill one nested object field (a vehicle's `depreciation`). */
  key: string;
  label: string;
  /** What a new record starts with (an edit shows what is stored). */
  initial?: string;
} & (
  | { input: "select"; options: readonly Option[] }
  | { input: "switch" }
  | {
      input: "text" | "date" | "rupees" | "percent" | "units" | "int" | "grams";
      optional?: boolean;
    }
  | { input: "instrument"; sources: readonly Option[]; codeLabel: string }
);

/** What the form holds per field: strings for inputs, booleans for switches. */
export type FieldInputs = Record<string, string | boolean>;

/** "12.5" grams → 12 500 mg, by string arithmetic. */
function parseGrams(input: string): number | null {
  const m = /^(\d{1,7})(?:\.(\d{1,3}))?$/.exec(ungroup(input) ?? "");
  return m ? Number(m[1]) * 1000 + Number((m[2] ?? "").padEnd(3, "0")) : null;
}

const parsers: Record<string, (s: string) => unknown> = {
  text: (s) => s,
  date: (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null),
  rupees: parseRupees,
  percent: parsePercent,
  units: readQuantity,
  int: (s) => (/^\d{1,4}$/.test(s) ? Number(s) : null),
  grams: parseGrams,
};

/** Paise (or any 2-decimal minor units) back to an input string: 1500050 → "15000.5". */
export const paiseToInput = (p: Paise) =>
  `${Math.floor(p / 100)}${
    p % 100
      ? `.${String(p % 100)
          .padStart(2, "0")
          .replace(/0$/, "")}`
      : ""
  }`;

const formatters: Record<string, (v: unknown) => string> = {
  rupees: (v) => paiseToInput(v as number),
  percent: (v) => bpsToPercent(v as number),
  int: (v) => String(v),
  grams: (v) => String((v as number) / 1000),
};

export interface ReadFields {
  /** The typed fields; a blank optional field is `undefined`, so a merge clears it. */
  data: Record<string, unknown>;
  /** Labels of fields that are filled in but can't be read. */
  unreadable: string[];
}

export function readFields(
  specs: readonly FieldSpec[],
  inputs: FieldInputs,
): ReadFields {
  const data: Record<string, unknown> = {};
  const unreadable: string[] = [];
  for (const spec of specs) {
    const raw = inputs[spec.key];
    if (spec.input === "switch") data[spec.key] = raw === true;
    else if (spec.input === "select") {
      const v = spec.options.find((o) => String(o[0]) === raw)?.[0];
      data[spec.key] = v === "" ? undefined : v;
    } else if (spec.input === "instrument") {
      const code = String(inputs["instrument.code"] ?? "").trim();
      data.instrument = code
        ? { source: inputs["instrument.source"], code }
        : undefined;
    } else {
      const s = String(raw ?? "").trim();
      if (!s) data[spec.key] = undefined;
      else {
        const v = parsers[spec.input]?.(s) ?? null;
        if (v === null) unreadable.push(spec.label);
        data[spec.key] = v ?? undefined;
      }
    }
  }
  foldGroups(specs, data, unreadable);
  return { data, unreadable };
}

/**
 * `group.part` values → `data.group = { part, … }`, all parts or none: a group with a part
 * left blank is unset, and its blank parts are flagged when another part is filled in.
 */
function foldGroups(
  specs: readonly FieldSpec[],
  data: Record<string, unknown>,
  unreadable: string[],
) {
  const groups = new Map<string, FieldSpec[]>();
  for (const spec of specs) {
    const [group, part] = spec.key.split(".");
    if (part) groups.set(group, [...(groups.get(group) ?? []), spec]);
  }
  for (const [group, parts] of groups) {
    const value: Record<string, unknown> = {};
    const blank: string[] = [];
    for (const spec of parts) {
      const v = data[spec.key];
      delete data[spec.key];
      if (v === undefined) blank.push(spec.label);
      else value[spec.key.split(".")[1]] = v;
    }
    if (blank.length === 0) data[group] = value;
    else {
      data[group] = undefined;
      if (blank.length < parts.length)
        for (const label of blank)
          if (!unreadable.includes(label)) unreadable.push(label);
    }
  }
}

/** A field's stored value, reading `group.part` keys from the nested object. */
function storedValue(data: Record<string, unknown>, key: string): unknown {
  const [group, part] = key.split(".");
  if (!part) return data[key];
  const nested = data[group];
  return nested && typeof nested === "object"
    ? (nested as Record<string, unknown>)[part]
    : undefined;
}

/**
 * The form's starting inputs: from a stored record when editing, else (no `stored`) each
 * field's `initial`, or its default.
 */
export function fieldInputs(
  specs: readonly FieldSpec[],
  stored?: Record<string, unknown>,
): FieldInputs {
  const out: FieldInputs = {};
  for (const spec of specs) {
    const v = stored ? storedValue(stored, spec.key) : spec.initial;
    if (spec.input === "switch") out[spec.key] = v === true;
    else if (spec.input === "select")
      out[spec.key] = String(v ?? spec.options[0]?.[0] ?? "");
    else if (spec.input === "instrument") {
      const i = v as { source?: string; code?: string } | undefined;
      out["instrument.source"] = String(i?.source ?? spec.sources[0]?.[0]);
      out["instrument.code"] = i?.code ?? "";
    } else if (v === undefined) out[spec.key] = "";
    // An `initial` is already what the input holds.
    else if (!stored) out[spec.key] = String(v);
    else out[spec.key] = formatters[spec.input]?.(v) ?? String(v);
  }
  return out;
}

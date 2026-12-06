/**
 * The interim spreadsheet's kind-specific columns → a kind's own fields (ADR-0088). Which
 * fields a kind has, and which are required, is read from its record schema, so the mapping
 * can't drift from `asset.ts` / `liability.ts`. A required field the template has no column
 * for gets the form's default (a choice's first option, a switch off) or is left for the
 * review step to ask about.
 */
import { z } from "zod";
import { parsePercent, parseRupees } from "@/domain/money";
import { assetKinds } from "@/domain/records/asset";
import { commonFields } from "@/domain/records/common";
import type { KindRef } from "@/domain/records/kind-labels";
import { liabilityKinds } from "@/domain/records/liability";
import { isQuantity } from "@/domain/units";
import { dateCell, decimalCell } from "./cells";

/** The template's optional columns that feed kind fields, as read from one row. */
export interface KindCells {
  units: string;
  source: string;
  code: string;
  interest: string;
  start: string;
  maturity: string;
  currency: string;
  balance: string;
  weight: string;
  who: string;
}

export const KIND_COLUMN_LABEL: Readonly<Record<keyof KindCells, string>> = {
  units: "Units",
  source: "Source",
  code: "Code",
  interest: "Interest %",
  start: "Start date",
  maturity: "Maturity date",
  currency: "Currency",
  balance: "Balance in currency",
  weight: "Weight (g)",
  who: "Who",
};

export interface KindFields {
  fields: Record<string, unknown>;
  /** Required choices set to the form's default, for the review step to confirm. */
  defaulted: string[];
  /** Required fields with no value: the review step asks for them. */
  missing: string[];
  /** Columns filled in that this kind has no field for (dropped, shown in review). */
  ignored: string[];
  /** Cells that are filled in but can't be read. */
  reasons: string[];
}

type Shape = Record<string, z.ZodType>;
const SHAPES = new Map<string, Shape>(
  [...assetKinds, ...liabilityKinds].map((s) => [
    s.shape.kind.value,
    s.shape as unknown as Shape,
  ]),
);
const SHARED = new Set([...Object.keys(commonFields.shape), "name", "value"]);
SHARED.add("kind");

/** Price sources each priced kind accepts; the first is the default. */
const SOURCES: Readonly<Record<string, readonly string[]>> = {
  mutualFund: ["amfi"],
  stock: ["nse", "bse"],
  crypto: ["crypto"],
  usStock: ["us"],
  rsu: ["us"],
};

type Reader = (raw: string, date1904: boolean) => unknown;

const date: Reader = (raw, d1904) => dateCell(raw, d1904);
const nonNegative = (raw: string, places: number) => {
  const t = decimalCell(raw, places);
  return t === null || t.startsWith("-") ? null : t;
};

/** Each column: the field keys it can fill (the first the kind has wins) and its reader. */
const COLUMNS: readonly [keyof KindCells, readonly string[], Reader][] = [
  [
    "units",
    ["quantity", "units"],
    (r) => {
      const t = nonNegative(r, 8);
      return t !== null && isQuantity(t) ? t : null;
    },
  ],
  [
    "interest",
    ["interestBps"],
    (r) => {
      const t = nonNegative(r, 2);
      return t === null ? null : parsePercent(t);
    },
  ],
  ["start", ["startDate", "vestingStart"], date],
  ["maturity", ["maturityDate", "expectedBy", "repayBy"], date],
  [
    "currency",
    ["currency"],
    (r) => {
      const t = r.trim().toUpperCase();
      return /^[A-Z]{3}$/.test(t) ? t : null;
    },
  ],
  [
    "balance",
    ["balanceMinor"],
    (r) => {
      const t = nonNegative(r, 2);
      return t === null ? null : parseRupees(t);
    },
  ],
  [
    "weight",
    ["weightMg"],
    (r) => {
      const t = nonNegative(r, 3);
      if (t === null) return null;
      const [whole, frac = ""] = t.split(".");
      const mg = Number(whole) * 1000 + Number(frac.padEnd(3, "0"));
      return mg >= 1 && Number.isSafeInteger(mg) ? mg : null;
    },
  ],
  [
    "who",
    ["counterparty", "beneficiary"],
    (r) => {
      const t = r.trim().replace(/\s+/g, " ");
      return t.length <= 80 ? t : null;
    },
  ],
];

/** The form's starting value for a required field, or `undefined` if it has none. */
function defaultOf(
  field: z.ZodType,
): { value: unknown; confirm: boolean } | undefined {
  if (field instanceof z.ZodEnum)
    return { value: field.options[0], confirm: true };
  if (field instanceof z.ZodUnion) {
    const first = field.options[0];
    if (first instanceof z.ZodLiteral)
      return { value: first.value, confirm: true };
  }
  if (field instanceof z.ZodBoolean) return { value: false, confirm: false };
  if (field instanceof z.ZodArray) return { value: [], confirm: false };
  return undefined;
}

export function kindFields(
  ref: KindRef,
  cells: KindCells,
  date1904: boolean,
): KindFields {
  const shape = SHAPES.get(ref.kind) ?? {};
  const out: KindFields = {
    fields: {},
    defaulted: [],
    missing: [],
    ignored: [],
    reasons: [],
  };

  for (const [col, keys, read] of COLUMNS) {
    const raw = cells[col].trim();
    if (!raw) continue;
    const key = keys.find((k) => k in shape);
    if (!key) {
      out.ignored.push(KIND_COLUMN_LABEL[col]);
      continue;
    }
    const value = read(raw, date1904);
    if (value === null || value === "")
      out.reasons.push(`${KIND_COLUMN_LABEL[col]}: can't read "${raw}"`);
    else out.fields[key] = value;
  }

  const code = cells.code.trim();
  const source = cells.source.trim().toLowerCase();
  const sources = SOURCES[ref.kind];
  if (!sources) {
    if (code) out.ignored.push(KIND_COLUMN_LABEL.code);
    if (source) out.ignored.push(KIND_COLUMN_LABEL.source);
  } else if (source && !sources.includes(source)) {
    out.reasons.push(
      `Source: "${cells.source.trim()}" isn't a price source for this type`,
    );
  } else if (code) {
    if (code.length > 32) out.reasons.push(`Code: "${code}" is too long`);
    else {
      out.fields.instrument = { source: source || sources[0], code };
      if (!source && sources.length > 1) out.defaulted.push("instrument");
    }
  }

  for (const [key, field] of Object.entries(shape)) {
    if (
      SHARED.has(key) ||
      key in out.fields ||
      field.safeParse(undefined).success
    )
      continue;
    const d = defaultOf(field);
    if (!d) out.missing.push(key);
    else {
      out.fields[key] = d.value;
      if (d.confirm) out.defaulted.push(key);
    }
  }
  return out;
}

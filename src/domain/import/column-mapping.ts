/**
 * The column mapping step's pure half (#263, ADR-0108): which row is the header, which
 * column feeds each field of a layout, the date format, and whether that is enough to read
 * rows. A mapping the user confirms is saved on the device under `headerKey` (ADR-0098 §9)
 * and found again by scanning the top rows for a saved key.
 */
import {
  HEADER_SCAN_ROWS,
  headerKey,
  matchPreset,
  PRESETS,
  type PresetId,
  presetDateFormat,
} from "./mapping";
import { type DateFormat, parseDate } from "./statement-cells";

/** A layout and its columns, complete or still being picked. */
export interface ColumnMapping {
  preset: PresetId | null;
  /** Index into the rows of the header row. */
  headerRow: number;
  /** Field → column index. */
  columns: Record<string, number>;
  dateFormat?: DateFormat;
}

/** What is kept per device for one header line: the header row is found by its key. */
export type SavedMapping = Omit<ColumnMapping, "headerRow" | "preset"> & {
  preset: PresetId;
};

export type SavedMappings = Readonly<Record<string, SavedMapping>>;

/** Fields whose cells are dates: they need the date format. */
const DATE_FIELDS = new Set(["date", "valueDate", "tradeDate"]);

const LABELS: Record<string, string> = {
  symbol: "Symbol",
  isin: "ISIN",
  name: "Name",
  quantity: "Quantity",
  averageCost: "Average cost",
  lastPrice: "Last price",
  closingPrice: "Closing price",
  currentValue: "Current value",
  tradeDate: "Trade date",
  exchange: "Exchange",
  tradeType: "Buy or sell",
  price: "Price",
  tradeId: "Trade ID",
  orderId: "Order ID",
  date: "Date",
  narration: "Narration",
  debit: "Debit (money out)",
  credit: "Credit (money in)",
  amount: "Amount",
  drCr: "Debit or credit",
  balance: "Balance",
  valueDate: "Value date",
  reference: "Reference",
};

export interface FieldInfo {
  field: string;
  label: string;
  required: boolean;
  date: boolean;
}

/** A layout's fields in preset order, with a label each. */
export function fieldsOf(preset: PresetId): FieldInfo[] {
  const fields = PRESETS[preset].fields as Record<string, { required?: true }>;
  return Object.entries(fields).map(([field, spec]) => ({
    field,
    label: LABELS[field] ?? field,
    required: spec.required === true,
    date: DATE_FIELDS.has(field),
  }));
}

/** True when the layout has a date field and no fixed format: the user names it. */
export function asksDateFormat(preset: PresetId): boolean {
  return (
    !presetDateFormat(preset) && fieldsOf(preset).some((f) => f.date === true)
  );
}

const filled = (row: readonly string[]) =>
  row.filter((c) => c.trim() !== "").length;

/**
 * The header of an unknown layout: the row with the most filled cells in the top
 * `HEADER_SCAN_ROWS` (preamble lines are narrow), the earliest on a tie; 0 if all blank.
 */
export function guessHeaderRow(rows: readonly (readonly string[])[]): number {
  let best = 0;
  for (let r = 1; r < Math.min(rows.length, HEADER_SCAN_ROWS); r++)
    if (filled(rows[r]) > filled(rows[best] ?? [])) best = r;
  return best;
}

/** A saved mapping whose header line is in the top rows and whose columns exist there. */
function savedMatch(
  rows: readonly (readonly string[])[],
  saved: SavedMappings,
): { key: string; mapping: ColumnMapping } | undefined {
  for (let r = 0; r < Math.min(rows.length, HEADER_SCAN_ROWS); r++) {
    const key = headerKey(rows[r]);
    const hit = Object.hasOwn(saved, key) ? saved[key] : undefined;
    if (!hit || !(hit.preset in PRESETS)) continue;
    const width = rows[r].length;
    if (Object.values(hit.columns).every((c) => c >= 0 && c < width))
      return { key, mapping: { ...hit, headerRow: r } };
  }
  return undefined;
}

export interface FirstMapping {
  mapping: ColumnMapping;
  /** Set when the mapping came from this device's saved ones. */
  savedKey?: string;
}

/**
 * Where the step starts: a saved mapping for this exact header first (it carries the date
 * format the user chose), then a matched preset, else a blank one on the widest row.
 */
export function firstMapping(
  rows: readonly (readonly string[])[],
  saved: SavedMappings,
): FirstMapping {
  const hit = savedMatch(rows, saved);
  if (hit) return { mapping: hit.mapping, savedKey: hit.key };
  const match = matchPreset(rows);
  if (match)
    return {
      mapping: {
        preset: match.preset,
        headerRow: match.headerRow,
        columns: { ...match.columns } as Record<string, number>,
        dateFormat: presetDateFormat(match.preset),
      },
    };
  return {
    mapping: { preset: null, headerRow: guessHeaderRow(rows), columns: {} },
  };
}

/** What still stops the mapping from reading rows, in words for the step; `[]` = ready. */
export function mappingProblems(mapping: ColumnMapping): string[] {
  const { preset, columns, dateFormat } = mapping;
  if (!preset) return ["Choose what this file is."];
  const problems: string[] = [];
  const fields = fieldsOf(preset);
  for (const f of fields)
    if (f.required && columns[f.field] === undefined)
      problems.push(`Choose the ${f.label.toLowerCase()} column.`);
  const used = new Map<number, string[]>();
  for (const f of fields) {
    const col = columns[f.field];
    if (col !== undefined) used.set(col, [...(used.get(col) ?? []), f.label]);
  }
  for (const labels of used.values())
    if (labels.length > 1)
      problems.push(`${labels.join(" and ")} use the same column.`);
  if (asksDateFormat(preset) && !dateFormat)
    problems.push("Choose the date format.");
  return problems;
}

/** The fields of a new layout, keeping only columns of fields it has. */
export function withPreset(
  mapping: ColumnMapping,
  preset: PresetId | null,
): ColumnMapping {
  if (!preset) return { ...mapping, preset, columns: {} };
  const columns: Record<string, number> = {};
  for (const { field } of fieldsOf(preset))
    if (mapping.columns[field] !== undefined)
      columns[field] = mapping.columns[field];
  return {
    ...mapping,
    preset,
    columns,
    dateFormat: presetDateFormat(preset) ?? mapping.dateFormat,
  };
}

export interface PreviewCell {
  field: string;
  text: string;
  /** For a date field: the day read in the chosen format, or `null` if it isn't one. */
  date?: string | null;
}

export interface PreviewRow {
  /** Index into the rows: a stable key, and the file's line for the user. */
  row: number;
  cells: PreviewCell[];
}

/** Up to `n` non-blank rows under the header, as the mapped fields would read them. */
export function previewRows(
  rows: readonly (readonly string[])[],
  mapping: ColumnMapping,
  n = 3,
): PreviewRow[] {
  if (!mapping.preset) return [];
  const fields = fieldsOf(mapping.preset).filter(
    (f) => mapping.columns[f.field] !== undefined,
  );
  const out: PreviewRow[] = [];
  for (let r = mapping.headerRow + 1; r < rows.length && out.length < n; r++) {
    if (filled(rows[r]) === 0) continue;
    out.push({
      row: r,
      cells: fields.map((f) => {
        const text = (rows[r][mapping.columns[f.field]] ?? "").trim();
        if (!f.date) return { field: f.field, text };
        const date =
          mapping.dateFormat && text
            ? parseDate(text, mapping.dateFormat)
            : null;
        return { field: f.field, text, date };
      }),
    });
  }
  return out;
}

/** The key and value to save a ready mapping under, or `undefined` if it isn't ready. */
export function toSaved(
  rows: readonly (readonly string[])[],
  mapping: ColumnMapping,
): { key: string; saved: SavedMapping } | undefined {
  if (!mapping.preset || mappingProblems(mapping).length) return undefined;
  const header = rows[mapping.headerRow];
  if (!header) return undefined;
  const saved: SavedMapping = {
    preset: mapping.preset,
    columns: { ...mapping.columns },
  };
  if (mapping.dateFormat) saved.dateFormat = mapping.dateFormat;
  return { key: headerKey(header), saved };
}

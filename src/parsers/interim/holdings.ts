/**
 * The interim net-worth spreadsheet's `Holdings` tab → one draft asset or liability per row,
 * or the reason a row doesn't map (ADR-0088). Pure and on-device: it reads the grids
 * `readXlsx` returns. Columns are found by their header, not their position; rows whose
 * name starts `EXAMPLE —` are the template's samples and are skipped. Drafts still carry
 * owner and goal *names*: the resolve step (#222) matches them to members and goals.
 */
import { type Paise, parseRupees } from "@/domain/money";
import type { AssetKind } from "@/domain/records/asset";
import { kindByLabel } from "@/domain/records/kind-labels";
import type { LiabilityKind } from "@/domain/records/liability";
import type { Sheet, Workbook } from "../xlsx";
import { dateCell, decimalCell } from "./cells";
import { type KindCells, kindFields } from "./kind-fields";
import { type OwnerShare, parseOwners } from "./owners";

/** The template version this importer reads (the 2026-11-01 template). */
export const TEMPLATE_VERSION = "1";

export class InterimError extends Error {
  override name = "InterimError";
}

export type HoldingDraft = (
  | { type: "asset"; kind: AssetKind }
  | { type: "liability"; kind: LiabilityKind }
) & {
  name: string;
  /** Positive; for a liability, what is still owed. */
  value: Paise;
  asOf: string;
  owners: OwnerShare[];
  goal?: string;
  notes?: string;
  /** Kind-specific fields: `quantity`, `instrument`, `interestBps`, … */
  fields: Record<string, unknown>;
  /** Field keys set to the form's default; the review step asks to confirm them. */
  defaulted: string[];
  /** Required field keys with no value; the review step asks for them. */
  missing: string[];
  /** Columns filled in that this kind doesn't use. */
  ignored: string[];
};

export type HoldingRow =
  | { row: number; status: "draft"; draft: HoldingDraft }
  | { row: number; status: "skipped" | "unmapped"; reasons: string[] };

/** Header text → column key; headers compare by letters and digits only, any case. */
const HEADERS = {
  name: "name",
  type: "type",
  value: "currentvalue",
  asOf: "asof",
  owners: "owners",
  units: "units",
  source: "source",
  code: "code",
  interest: "interest",
  start: "startdate",
  maturity: "maturitydate",
  currency: "currency",
  balance: "balanceincurrency",
  weight: "weightg",
  who: "who",
  goal: "goal",
  notes: "notes",
} as const;
type Column = keyof typeof HEADERS;
type Cells = Record<Column, string>;

const REQUIRED: readonly Column[] = ["name", "type", "value"];
/** The header is within the first rows (a title may sit above it). */
const HEADER_SEARCH = 10;
const EXAMPLE = /^EXAMPLE\s*[—–-]/i;

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const sheetNamed = (wb: Workbook, name: string): Sheet | undefined =>
  wb.sheets.find((s) => key(s.name) === key(name));

/** True for the interim template: any other workbook goes to the mapping step (#263). */
export const hasHoldingsTab = (wb: Workbook): boolean =>
  sheetNamed(wb, "Holdings") !== undefined;

/**
 * Refuses a workbook from another template version: the `Lists` tab may carry a
 * `Template version` cell with the version to its right. The 2026-11-01 template has none,
 * so a missing cell means version 1.
 */
function checkVersion(wb: Workbook): void {
  for (const row of sheetNamed(wb, "Lists")?.rows ?? []) {
    const at = row.findIndex((c) => key(c) === "templateversion");
    if (at < 0) continue;
    const version =
      row
        .slice(at + 1)
        .find((c) => c.trim())
        ?.trim() ?? "";
    if (version !== TEMPLATE_VERSION && version !== `${TEMPLATE_VERSION}.0`)
      throw new InterimError(
        `This is template version ${version || "(blank)"}; the importer reads version ${TEMPLATE_VERSION}.`,
      );
    return;
  }
}

function findHeader(rows: string[][]) {
  for (let r = 0; r < Math.min(rows.length, HEADER_SEARCH); r++) {
    const keys = rows[r].map(key);
    const at = {} as Record<Column, number>;
    for (const col of Object.keys(HEADERS) as Column[])
      at[col] = keys.indexOf(HEADERS[col]);
    if (REQUIRED.every((c) => at[c] >= 0)) return { row: r, at };
  }
  throw new InterimError(
    "The Holdings tab has no header row with Name, Type and Current value ₹.",
  );
}

/** Reads the `Holdings` tab. Throws `InterimError` if the workbook isn't the template. */
export function readHoldings(
  wb: Workbook,
  opts: { today: string },
): HoldingRow[] {
  checkVersion(wb);
  const sheet = sheetNamed(wb, "Holdings");
  if (!sheet) throw new InterimError("The workbook has no Holdings tab.");
  const header = findHeader(sheet.rows);
  const out: HoldingRow[] = [];
  for (let r = header.row + 1; r < sheet.rows.length; r++) {
    const line = sheet.rows[r];
    const cells = {} as Cells;
    for (const col of Object.keys(HEADERS) as Column[])
      cells[col] = header.at[col] < 0 ? "" : (line[header.at[col]] ?? "");
    if (Object.values(cells).every((c) => !c.trim())) continue;
    out.push(mapRow(r + 1, cells, wb.date1904, opts.today));
  }
  return out;
}

function mapRow(
  row: number,
  cells: Cells,
  date1904: boolean,
  today: string,
): HoldingRow {
  const name = cells.name.trim().replace(/\s+/g, " ");
  if (EXAMPLE.test(name))
    return { row, status: "skipped", reasons: ["Example row"] };
  const reasons: string[] = [];

  if (!name) reasons.push("No name");
  else if (name.length > 80) reasons.push("Name is longer than 80 characters");

  const typeText = cells.type.trim();
  const ref = typeText ? kindByLabel(typeText) : undefined;
  if (!typeText) reasons.push("No type");
  else if (!ref) reasons.push(`Unknown type "${typeText}"`);

  const value = readValue(cells.value, reasons);

  const asOf = cells.asOf.trim() ? dateCell(cells.asOf, date1904) : today;
  if (!asOf) reasons.push(`As of: can't read "${cells.asOf.trim()}"`);

  const owners = parseOwners(cells.owners);
  if (!owners.ok) reasons.push(owners.reason);

  const notes = cells.notes.trim();
  if (notes.length > 2000)
    reasons.push("Notes are longer than 2,000 characters");
  const goal = cells.goal.trim().replace(/\s+/g, " ");

  const kind = ref && kindFields(ref, cells satisfies KindCells, date1904);
  if (kind) reasons.push(...kind.reasons);

  if (reasons.length || !ref || !kind || value === null || !asOf || !owners.ok)
    return { row, status: "unmapped", reasons };
  return {
    row,
    status: "draft",
    draft: {
      ...ref,
      name,
      value,
      asOf,
      owners: owners.owners,
      ...(goal ? { goal } : {}),
      ...(notes ? { notes } : {}),
      fields: kind.fields,
      defaulted: kind.defaulted,
      missing: kind.missing,
      ignored: kind.ignored,
    },
  };
}

/** `Current value ₹` → paise; positive, liabilities included (the amount outstanding). */
function readValue(raw: string, reasons: string[]): Paise | null {
  const text = raw.trim();
  if (!text) {
    reasons.push("No current value");
    return null;
  }
  const t = decimalCell(text, 2);
  if (t?.startsWith("-")) {
    reasons.push(
      "Current value is negative: enter a loan or card as the amount owed",
    );
    return null;
  }
  const paise = t === null ? null : parseRupees(t);
  if (paise === null) reasons.push(`Current value: can't read "${text}"`);
  return paise;
}

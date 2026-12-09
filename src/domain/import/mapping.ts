/**
 * Finds a statement's header row and maps its columns to fields (ADR-0098 §9, ADR-0101).
 * Headers are compared after `normaliseHeader`, exactly against each preset's aliases: no
 * fuzzy matching, so a column is never mapped by a near miss. Works on the `string[][]`
 * that `readCsv` and `readXlsx` both return.
 */
import type { DateFormat } from "./statement-cells";

interface FieldSpec {
  readonly aliases: readonly string[];
  readonly required?: true;
}

interface PresetSpec {
  readonly label: string;
  /** The format its date columns use; `undefined` → ask (bank layouts vary). */
  readonly dateFormat?: DateFormat;
  readonly fields: Readonly<Record<string, FieldSpec>>;
}

const BANK_DATE = [
  "Date",
  "Txn Date",
  "Tran Date",
  "Transaction Date",
  "Posting Date",
];
const NARRATION = [
  "Narration",
  "Description",
  "Particulars",
  "Remarks",
  "Transaction Remarks",
  "Transaction Details",
  "Details",
];
const BALANCE = [
  "Balance",
  "Closing Balance",
  "Balance (INR)",
  "Available Balance",
];
const VALUE_DATE = ["Value Date", "Value Dt"];
const REF = [
  "Ref No.",
  "Ref/Chq No.",
  "Chq./Ref.No.",
  "Chq/Ref No.",
  "Cheque No.",
  "Cheque Number",
  "Chq No.",
  "Reference No.",
];

/** Order breaks ties: a row matching two presets equally takes the earlier one. */
export const PRESETS = {
  "zerodha-holdings": {
    label: "Zerodha holdings",
    fields: {
      symbol: {
        aliases: ["Instrument", "Symbol", "Tradingsymbol"],
        required: true,
      },
      isin: { aliases: ["ISIN"] },
      quantity: {
        aliases: ["Qty.", "Quantity", "Quantity Available"],
        required: true,
      },
      averageCost: { aliases: ["Avg. cost", "Average Price"], required: true },
      lastPrice: { aliases: ["LTP", "Previous Closing Price"] },
      currentValue: { aliases: ["Cur. val"] },
    },
  },
  "zerodha-tradebook": {
    label: "Zerodha tradebook",
    dateFormat: "YYYY-MM-DD",
    fields: {
      symbol: { aliases: ["symbol"], required: true },
      isin: { aliases: ["isin"] },
      tradeDate: { aliases: ["trade_date"], required: true },
      exchange: { aliases: ["exchange"] },
      tradeType: { aliases: ["trade_type"], required: true },
      quantity: { aliases: ["quantity"], required: true },
      price: { aliases: ["price"], required: true },
      tradeId: { aliases: ["trade_id"] },
      orderId: { aliases: ["order_id"] },
    },
  },
  "groww-holdings": {
    label: "Groww holdings",
    fields: {
      name: { aliases: ["Stock Name", "Company Name"], required: true },
      isin: { aliases: ["ISIN"], required: true },
      quantity: { aliases: ["Quantity"], required: true },
      averageCost: {
        aliases: ["Average buy price", "Avg. Buy Price"],
        required: true,
      },
      closingPrice: { aliases: ["Closing price"] },
      currentValue: { aliases: ["Closing value", "Current Value"] },
    },
  },
  bank: {
    label: "Bank statement",
    fields: {
      date: { aliases: BANK_DATE, required: true },
      narration: { aliases: NARRATION, required: true },
      debit: {
        aliases: [
          "Debit",
          "Debit Amount",
          "Withdrawal",
          "Withdrawals",
          "Withdrawal Amt.",
          "Withdrawal Amount",
          "Withdrawal Amount (INR)",
          "Dr",
        ],
        required: true,
      },
      credit: {
        aliases: [
          "Credit",
          "Credit Amount",
          "Deposit",
          "Deposits",
          "Deposit Amt.",
          "Deposit Amount",
          "Deposit Amount (INR)",
          "Cr",
        ],
        required: true,
      },
      balance: { aliases: BALANCE },
      valueDate: { aliases: VALUE_DATE },
      reference: { aliases: REF },
    },
  },
  "bank-signed": {
    label: "Bank statement (one amount column)",
    fields: {
      date: { aliases: BANK_DATE, required: true },
      narration: { aliases: NARRATION, required: true },
      amount: {
        aliases: ["Amount", "Amount (INR)", "Transaction Amount", "Txn Amount"],
        required: true,
      },
      drCr: {
        aliases: [
          "Dr/Cr",
          "Cr/Dr",
          "Dr / Cr",
          "Debit/Credit",
          "Type",
          "Txn Type",
        ],
      },
      balance: { aliases: BALANCE },
      valueDate: { aliases: VALUE_DATE },
      reference: { aliases: REF },
    },
  },
} as const satisfies Record<string, PresetSpec>;

export type PresetId = keyof typeof PRESETS;
export type PresetField<P extends PresetId> =
  keyof (typeof PRESETS)[P]["fields"];

export type PresetMatch = {
  [P in PresetId]: {
    preset: P;
    /** Index into the rows of the header row (rows above it are preamble). */
    headerRow: number;
    /** Field → column index. Every required field is present. */
    columns: Partial<Record<PresetField<P>, number>>;
  };
}[PresetId];

/** How far down a header may sit: bank exports open with account preamble lines. */
export const HEADER_SCAN_ROWS = 20;

/**
 * A header cell compared case- and punctuation-blind: `"Withdrawal Amt."`,
 * `"withdrawal_amt"` and `" WITHDRAWAL  AMT "` all become `"withdrawal amt"`.
 */
export function normaliseHeader(cell: string): string {
  return cell
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * A stable key for a header line, to save an unknown layout's mapping on the device
 * (ADR-0098 §9). FNV-1a 64 over the normalised cells (trailing blanks dropped): a lookup
 * key, not a security boundary. Header names are not user data; preamble rows never enter.
 */
export function headerKey(headerRow: readonly string[]): string {
  const cells = headerRow.map(normaliseHeader);
  while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
  const line = cells.join("\u001f");
  let hash = BigInt("0xcbf29ce484222325");
  const prime = BigInt("0x100000001b3");
  const mask = BigInt("0xffffffffffffffff");
  for (const byte of new TextEncoder().encode(line))
    hash = ((hash ^ BigInt(byte)) * prime) & mask;
  return hash.toString(16).padStart(16, "0");
}

/** Normalised alias → field, per preset, built once. */
const ALIASES = new Map(
  Object.entries(PRESETS).map(([id, spec]) => [
    id,
    Object.entries(spec.fields as Record<string, FieldSpec>).map(
      ([field, f]) => ({
        field,
        required: f.required === true,
        aliases: new Set(f.aliases.map(normaliseHeader)),
      }),
    ),
  ]),
);

/** The columns of one preset in a header row, or `undefined` if a required one is missing. */
export function matchColumns(
  headerRow: readonly string[],
  preset: PresetId,
): Record<string, number> | undefined {
  const cells = headerRow.map(normaliseHeader);
  const taken = new Set<number>();
  const columns: Record<string, number> = {};
  for (const { field, required, aliases } of ALIASES.get(preset) ?? []) {
    const col = cells.findIndex((c, i) => !taken.has(i) && aliases.has(c));
    if (col >= 0) {
      columns[field] = col;
      taken.add(col);
    } else if (required) return undefined;
  }
  return columns;
}

/**
 * The first row in the top `HEADER_SCAN_ROWS` that is a preset's header, with the preset
 * that maps the most columns there; `undefined` → the mapping step asks.
 */
export function matchPreset(
  rows: readonly (readonly string[])[],
): PresetMatch | undefined {
  const ids = Object.keys(PRESETS) as PresetId[];
  for (let r = 0; r < Math.min(rows.length, HEADER_SCAN_ROWS); r++) {
    let best: PresetMatch | undefined;
    let bestCount = 0;
    for (const preset of ids) {
      const columns = matchColumns(rows[r], preset);
      const count = columns ? Object.keys(columns).length : 0;
      if (columns && count > bestCount) {
        best = { preset, headerRow: r, columns } as PresetMatch;
        bestCount = count;
      }
    }
    if (best) return best;
  }
  return undefined;
}

/** A preset's fixed date format, if it has one (bank layouts don't). */
export function presetDateFormat(preset: PresetId): DateFormat | undefined {
  const spec: PresetSpec = PRESETS[preset];
  return spec.dateFormat;
}

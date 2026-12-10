/**
 * The NSDL or CDSL consolidated account statement → statement date, investor, each demat
 * account's holdings by ISIN, and the non-demat fund folios (ADR-0098 §2, §5, ADR-0102).
 * Pure over `PdfLine[]`: no pdf.js, no network. Lines are read in order as a small state
 * machine: an account line opens an account, headings set the section, a line holding an
 * ISIN is a row. Problems become shape-only `reasons` (never a name, id, PAN or figure);
 * it never throws.
 */
import {
  type AccountLine,
  accountIn,
  type DematAccount,
  type DematFolio,
  type DematHolding,
  type DepositoryStatement,
  InvestorReader,
  statementDateIn,
} from "./depository-head";
import {
  amountsIn,
  classifyIsin,
  DATE_TOKEN,
  type HoldingKind,
  isinIn,
  pickFigures,
  readRow,
  textOnly,
} from "./depository-rows";
import { lineText, type PdfLine } from "./lines";

export type {
  DematAccount,
  DematFolio,
  DematHolding,
  DepositoryStatement,
} from "./depository-head";
export type { HoldingKind } from "./depository-rows";

const ROW_DATE = new RegExp(`(?:^|\\s)${DATE_TOKEN}(?:\\s|$)`);
const NOISE = [
  /^Page\s+\d+\s+of\s+\d+$/i,
  /Consolidated\s+Account\s+Statement/i,
];
const FOLIO_HEAD =
  /Mutual\s+Fund\s+Folios|Units\s+held\s+with\s+(?:MF|RTA|the\s+AMC)|MF\s*\/\s*RTA/i;
const TX_HEAD = /^(?:Statement\s+of\s+)?Transactions?\b|Transaction\s+Details/i;
const TOTAL = /^(?:Sub[\s-]*|Grand\s+)?Total\b/i;
const AMC = /^[A-Za-z0-9&.'() -]+Mutual Fund$/i;
const HINTS: [RegExp, HoldingKind][] = [
  [/^Equit(?:y|ies)\b/i, "equity"],
  [/^Mutual\s+Funds?\b/i, "mutualFund"],
  [
    /^(?:Corporate\s+Bonds?|Government\s+Securities|Bonds?|Debentures?|Sovereign\s+Gold)\b/i,
    "bond",
  ],
  [/^(?:Preference\s+Shares|Others?)\b/i, "other"],
];
/** How far (pt) a wrapped name's first cell may sit from the name column. */
const WRAP_X = 15;

type Account = DematAccount & { key: string };
type Wrap = {
  target: { name: string } | { scheme: string };
  page: number;
  x: number;
  wraps: number;
};

type State = {
  reasons: string[];
  accounts: Account[];
  folios: DematFolio[];
  account: Account | null;
  section: "holdings" | "folios" | "skip";
  hint: HoldingKind | null;
  amc: string | undefined;
  symbolColumn: boolean;
  last: Wrap | null;
  /** Rows since the last total, and the sums a total line may print. */
  rows: number;
  sums: {
    sinceTotal: number;
    sinceHeading: number;
    account: number;
    all: number;
  };
};

/**
 * `_kind` is what `detectStatement` said. Each account's depository is read from its own id
 * instead, since an NSDL CAS lists CDSL accounts too.
 */
export function parseDepository(
  lines: readonly PdfLine[],
  _kind: "nsdl" | "cdsl",
): DepositoryStatement {
  try {
    return run(Array.isArray(lines) ? lines : []);
  } catch {
    return {
      statementDate: null,
      investor: { name: "" },
      accounts: [],
      folios: [],
      reasons: ["The statement could not be read"],
    };
  }
}

function run(lines: readonly PdfLine[]): DepositoryStatement {
  const s: State = {
    reasons: [],
    accounts: [],
    folios: [],
    account: null,
    section: "holdings",
    hint: null,
    amc: undefined,
    symbolColumn: false,
    last: null,
    rows: 0,
    sums: { sinceTotal: 0, sinceHeading: 0, account: 0, all: 0 },
  };
  const investor = new InvestorReader();
  let date: string | null = null;

  lines.forEach((line, i) => {
    if (!line || !Array.isArray(line.cells)) return;
    const t = lineText(line);
    if (!t) return;
    date ??= statementDateIn(t);
    if (NOISE.some((re) => re.test(t))) return;
    investor.read(t, s.accounts.length === 0);
    const acct = accountIn(t);
    if (acct) openAccount(s, acct);
    else if (isinIn(t)) onRow(s, line, t, i + 1);
    else onText(s, line, t, i + 1);
  });

  if (!date) s.reasons.unshift("No statement date");
  if (!s.accounts.some((a) => a.holdings.length) && !s.folios.length)
    s.reasons.push("No holding found");
  if (!investor.name) s.reasons.push("No investor name");
  return {
    statementDate: date,
    investor: investor.result(),
    accounts: s.accounts.map(({ key: _k, ...rest }) => rest),
    folios: s.folios,
    reasons: s.reasons,
  };
}

function heading(s: State): void {
  s.last = null;
  s.sums.sinceHeading = 0;
}

/** An account seen again (the summary page lists each one) is the same account. */
function openAccount(s: State, acct: AccountLine): void {
  s.account = s.accounts.find((a) => a.key === acct.key) ?? null;
  if (!s.account) {
    s.account = { ...acct, holdings: [] };
    s.accounts.push(s.account);
  }
  s.section = "holdings";
  s.hint = null;
  heading(s);
  s.rows = 0;
  s.sums.sinceTotal = 0;
  s.sums.account = 0;
}

function onText(s: State, line: PdfLine, t: string, n: number): void {
  if (FOLIO_HEAD.test(t)) {
    s.section = "folios";
    s.amc = undefined;
    heading(s);
    return;
  }
  if (TX_HEAD.test(t)) {
    s.section = "skip";
    s.last = null;
    return;
  }
  if (s.section === "folios" && AMC.test(t)) {
    s.amc = t;
    s.last = null;
    return;
  }
  if (TOTAL.test(t)) {
    const sums = Object.values(s.sums);
    const figures = amountsIn(t);
    if (s.rows > 0 && figures.length && !figures.some((f) => sums.includes(f)))
      s.reasons.push(`Line ${n}: a total doesn't match the rows above it`);
    s.rows = 0;
    s.sums.sinceTotal = 0;
    heading(s);
    return;
  }
  const hint = HINTS.find(([re]) => re.test(t));
  if (hint) {
    s.hint = hint[1];
    if (s.section !== "folios" || hint[1] !== "mutualFund")
      s.section = "holdings";
    heading(s);
    return;
  }
  if (/\bISIN\b/i.test(t)) {
    s.symbolColumn = /\bSymbol\b/i.test(t);
    s.last = null;
    return;
  }
  if (!wrapName(s, line, t)) s.last = null;
}

/** A text-only line under the last row's name, on its page, continues the name (≤ 2). */
function wrapName(s: State, line: PdfLine, t: string): boolean {
  const w = s.last;
  const first = line.cells.find(
    (c) => typeof c?.text === "string" && c.text.trim(),
  );
  if (
    !w ||
    w.wraps >= 2 ||
    s.section === "skip" ||
    line.page !== w.page ||
    !first ||
    !(Math.abs(first.x - w.x) <= WRAP_X) ||
    !textOnly(line)
  )
    return false;
  w.wraps++;
  if ("name" in w.target) w.target.name += ` ${t}`;
  else w.target.scheme += ` ${t}`;
  return true;
}

function onRow(s: State, line: PdfLine, t: string, n: number): void {
  s.last = null;
  if (s.section === "skip" || ROW_DATE.test(t)) return;
  const folio = s.section === "folios";
  const row = readRow(line, folio);
  if (!row) return;
  const texts =
    s.symbolColumn && !folio && row.texts.length > 1
      ? row.texts.slice(1)
      : row.texts;
  const label = texts.map((c) => c.text).join(" ");
  const where = folio ? `Folio ${s.folios.length + 1}` : `Holding on line ${n}`;
  if (!folio && !s.account) {
    s.reasons.push(`Line ${n}: a holding outside a demat account`);
    return;
  }
  const picked = pickFigures(row.figures);
  if (!picked) {
    s.reasons.push(`${where}: quantity, price and value can't be read`);
    return;
  }
  if (!label) s.reasons.push(`${where}: no name`);
  s.rows++;
  for (const k of ["sinceTotal", "sinceHeading", "account", "all"] as const)
    s.sums[k] += picked.value;
  const wrap = { page: line.page, x: texts[0]?.x ?? Number.NaN, wraps: 0 };
  if (folio) {
    if (!row.folio) s.reasons.push(`${where}: no folio number`);
    const f: DematFolio = {
      ...(s.amc ? { amc: s.amc } : {}),
      scheme: label,
      isin: row.isin,
      folio: row.folio ?? "",
      units: picked.quantity,
      ...(picked.price ? { nav: picked.price } : {}),
      value: picked.value,
    };
    s.folios.push(f);
    s.last = { target: f, ...wrap };
    return;
  }
  const h: DematHolding = {
    isin: row.isin,
    name: label,
    kind: classifyIsin(row.isin, s.hint),
    quantity: picked.quantity,
    ...(picked.price ? { price: picked.price } : {}),
    value: picked.value,
  };
  s.account?.holdings.push(h);
  s.last = { target: h, ...wrap };
}

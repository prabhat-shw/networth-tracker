/**
 * Parsed CAS statements → import rows (#260, ADR-0098 §5, ADR-0106). A CAMS folio becomes
 * one `mutualFund` draft carrying its replayed `history`; a demat ISIN becomes one `stock`,
 * `mutualFund` or `bond` draft (one per ISIN, summed across the statement's demat accounts).
 * The instrument comes from the universes' `isins` maps; an ISIN no universe lists keeps the
 * ISIN as its code and the statement's value. The investor is the one owner of every row, so
 * the review asks about that name once. Pure: the universes are passed in, nothing is fetched.
 */
import { replayHistory } from "@/domain/import/history";
import type { ImportDraft } from "@/domain/import/resolve";
import type { ImportRow } from "@/domain/import/review";
import type { Universes } from "@/domain/prices/universe";
import { FULL_BPS } from "@/domain/records/common";
import { formatUnits, isQuantity, toUnits } from "@/domain/units";
import type { CamsStatement, CasFolio } from "./cams";
import type { DepositoryStatement } from "./depository-head";
import { casMovements } from "./movements";

type Source = "amfi" | "nse" | "bse";

const NAME_MAX = 80;

/** The first universe (in order) whose `isins` lists the ISIN, else the ISIN itself. */
export function instrumentOf(
  isin: string,
  universes: Universes,
  order: readonly Source[],
): { source: Source; code: string } {
  for (const source of order) {
    const code = universes[source]?.isins?.[isin];
    if (code) return { source, code };
  }
  return { source: order[0] as Source, code: isin };
}

/** `direct`/`regular` from the scheme name; unnamed plans default to regular. */
export function planOf(scheme: string): {
  plan: "direct" | "regular";
  named: boolean;
} {
  if (/\bdirect\b/i.test(scheme)) return { plan: "direct", named: true };
  return { plan: "regular", named: /\bregular\b/i.test(scheme) };
}

const ownersOf = (investor: { name: string }) => [
  { name: investor.name.trim() || "Me", shareBps: FULL_BPS },
];

const skipped = (row: number, reason: string): ImportRow => ({
  row,
  status: "skipped",
  reasons: [reason],
});
const unmapped = (row: number, reason: string): ImportRow => ({
  row,
  status: "unmapped",
  reasons: [reason],
});

function camsRow(
  f: CasFolio,
  row: number,
  owners: ImportDraft["owners"],
  asOfFallback: string | null,
  universes: Universes,
): ImportRow {
  if (!f.isin) return unmapped(row, "The scheme has no ISIN on the statement.");
  const closing = f.closingUnits?.trim() ?? "";
  if (!isQuantity(closing))
    return unmapped(row, "The closing units are unreadable.");
  if (toUnits(closing) <= BigInt(0))
    return skipped(row, "No units held at the statement's end.");
  if (f.value === null) return unmapped(row, "The market value is missing.");
  const asOf = f.navDate ?? asOfFallback;
  if (!asOf) return unmapped(row, "The statement has no date.");

  const quantity = formatUnits(toUnits(closing));
  const history = replayHistory({
    movements: casMovements(f.transactions),
    closingUnits: quantity,
    ...(f.openingUnits !== null ? { openingUnits: f.openingUnits } : {}),
  });
  const { plan, named } = planOf(f.scheme);
  return {
    row,
    status: "draft",
    draft: {
      type: "asset",
      kind: "mutualFund",
      name: f.scheme.slice(0, NAME_MAX),
      value: f.value,
      asOf,
      owners,
      fields: {
        quantity,
        instrument: instrumentOf(f.isin, universes, ["amfi"]),
        folio: f.folio.replace(/\s+/g, "").slice(0, 32),
        plan,
        ...(f.amc ? { institution: f.amc.slice(0, NAME_MAX) } : {}),
        ...(history.lots ? { lots: history.lots } : {}),
      },
      // The AMC fills an empty institution but never replaces the user's own.
      defaulted: [
        ...(named ? [] : ["plan"]),
        ...(f.amc ? ["institution"] : []),
      ],
      missing: [],
      history,
    },
  };
}

/** One row per scheme held in a folio, numbered from 1 in statement order. */
export function camsRows(s: CamsStatement, universes: Universes): ImportRow[] {
  const owners = ownersOf(s.investor);
  return s.folios.map((f, i) =>
    camsRow(f, i + 1, owners, s.period?.to ?? null, universes),
  );
}

type Held = {
  isin: string;
  name: string;
  kind: "equity" | "mutualFund" | "bond" | "other";
  units: bigint;
  value: number;
  folio?: string;
};

function bondType(isin: string, name: string) {
  if (/sovereign\s+gold|\bSGB\b/i.test(name)) return "sgb";
  return /^IN[0-8]/.test(isin) ? "government" : "corporate";
}

function dematRow(
  h: Held,
  row: number,
  owners: ImportDraft["owners"],
  asOf: string,
  universes: Universes,
): ImportRow {
  if (h.units <= BigInt(0))
    return skipped(row, "No units held at the statement's end.");
  const base = {
    type: "asset" as const,
    name: h.name.slice(0, NAME_MAX),
    value: h.value,
    asOf,
    owners,
    missing: [],
  };
  const quantity = formatUnits(h.units);
  if (h.kind === "equity")
    return {
      row,
      status: "draft",
      draft: {
        ...base,
        kind: "stock",
        fields: {
          quantity,
          instrument: instrumentOf(h.isin, universes, ["nse", "bse"]),
        },
        defaulted: [],
      },
    };
  if (h.kind === "mutualFund") {
    const { plan, named } = planOf(h.name);
    return {
      row,
      status: "draft",
      draft: {
        ...base,
        kind: "mutualFund",
        fields: {
          quantity,
          instrument: instrumentOf(h.isin, universes, ["amfi", "nse", "bse"]),
          plan,
          ...(h.folio
            ? { folio: h.folio.replace(/\s+/g, "").slice(0, 32) }
            : {}),
        },
        defaulted: named ? [] : ["plan"],
      },
    };
  }
  if (h.kind === "bond")
    return {
      row,
      status: "draft",
      draft: {
        ...base,
        kind: "bond",
        fields: { bondType: bondType(h.isin, h.name) },
        defaulted: ["bondType"],
      },
    };
  return unmapped(row, "The ISIN is not a share, fund or bond.");
}

/**
 * Demat holdings (one row per ISIN, summed across accounts) then non-demat folios (one row
 * per folio), numbered from 1. A depository CAS carries no transactions: no `history`.
 */
export function depositoryRows(
  s: DepositoryStatement,
  universes: Universes,
): ImportRow[] {
  const owners = ownersOf(s.investor);
  const byIsin = new Map<string, Held>();
  const order: Held[] = [];
  for (const a of s.accounts)
    for (const h of a.holdings) {
      const units = isQuantity(h.quantity) ? toUnits(h.quantity) : BigInt(0);
      const seen = byIsin.get(h.isin);
      if (seen) {
        seen.units += units;
        seen.value += h.value;
        continue;
      }
      const held: Held = { ...h, units };
      byIsin.set(h.isin, held);
      order.push(held);
    }
  const folios: Held[] = s.folios.map((f) => ({
    isin: f.isin,
    name: f.scheme,
    kind: "mutualFund",
    units: isQuantity(f.units) ? toUnits(f.units) : BigInt(0),
    value: f.value,
    folio: f.folio,
  }));
  return [...order, ...folios].map((h, i) =>
    s.statementDate
      ? dematRow(h, i + 1, owners, s.statementDate, universes)
      : unmapped(i + 1, "The statement has no date."),
  );
}

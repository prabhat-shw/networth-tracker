/**
 * Insights cards that need only today's shape (UX.md §3.10, §11.5–11.6, #200, ADR-0078): the
 * liquidity ladder and concentration risk. Household figures, pure; money is integer paise and
 * a share of assets is integer basis points.
 */
import type { Paise } from "../money";
import type { Valuation } from "../prices/valuation";
import type { AssetData, AssetKind } from "../records/asset";
import { allocatedPaise, FULL_BPS } from "../records/common";

/** One asset in net worth, valued now: what every snapshot card reads. */
export interface Holding {
  id: string;
  name: string;
  kind: AssetKind;
  value: Paise;
  /** Trimmed; absent when the user left it blank. */
  institution?: string;
  /** When the user last set the manual value. */
  asOf: string;
  /** Set when a price valued it: the price's trading day and whether its file is stale. */
  price?: { asOf: string; stale: boolean };
  /** The part tagged to goals, never more than `value`. */
  earmarked: Paise;
  /** `source:code` for a listed holding. */
  instrument?: string;
  /** Set when the record names at least one nominee (#25, #31). */
  nominated?: true;
}

/** A holding from a record and its valuation; `null` when it sits outside net worth. */
export function holdingOf(
  id: string,
  data: AssetData,
  v: Valuation,
): Holding | null {
  if (!data.includeInNetWorth) return null;
  const institution = data.institution?.trim();
  return {
    id,
    name: data.name,
    kind: data.kind,
    value: v.value,
    ...(institution ? { institution } : {}),
    asOf: data.asOf,
    ...(v.source === "market"
      ? { price: { asOf: v.asOf, stale: v.stale } }
      : {}),
    earmarked: Math.min(allocatedPaise(data.allocations, v.value), v.value),
    ...("instrument" in data && data.instrument
      ? { instrument: `${data.instrument.source}:${data.instrument.code}` }
      : {}),
    ...(data.nominees?.length ? { nominated: true as const } : {}),
  };
}

/** A share of `total` in basis points, rounded half-up; 0 when there is nothing. */
export const shareBps = (amount: Paise, total: Paise) =>
  total > 0 ? Math.round((amount * FULL_BPS) / total) : 0;

const sumOf = (hs: readonly Holding[]) => hs.reduce((t, h) => t + h.value, 0);

// ── Liquidity ladder (§11.5) ──────────────────────────────────────────────

export const TIERS = ["today", "month", "year", "locked", "illiquid"] as const;
export type Tier = (typeof TIERS)[number];

/** Every kind sits in exactly one tier, so the tiers sum to total assets (ADR-0078). */
export const LIQUIDITY_TIER: Readonly<Record<AssetKind, Tier>> = {
  bankAccount: "today",
  cash: "today",
  wallet: "today",
  foreignBank: "today",
  fixedDeposit: "month",
  recurringDeposit: "month",
  mutualFund: "month",
  stock: "month",
  bond: "month",
  crypto: "month",
  usStock: "month",
  rsu: "month",
  preciousMetal: "month",
  moneyLent: "year",
  securityDeposit: "year",
  reimbursement: "year",
  chitFund: "year",
  p2pLending: "year",
  ppf: "locked",
  epf: "locked",
  nps: "locked",
  sukanyaSamriddhi: "locked",
  smallSavings: "locked",
  employerBenefit: "locked",
  insurance: "locked",
  realEstate: "illiquid",
  vehicle: "illiquid",
  valuable: "illiquid",
  unlisted: "illiquid",
};

export interface Ladder {
  total: Paise;
  /** Non-empty tiers, fastest first; amounts sum to `total`. */
  tiers: { tier: Tier; amount: Paise; earmarked: Paise }[];
  /** Gold sits in "month" at its price, before any resale discount. */
  goldHaircut: boolean;
  /** A deposit in "month" pays a penalty if broken early. */
  breakPenalty: boolean;
}

export function liquidityLadder(holdings: readonly Holding[]): Ladder {
  const amount = new Map<Tier, Paise>();
  const earmarked = new Map<Tier, Paise>();
  for (const h of holdings) {
    const t = LIQUIDITY_TIER[h.kind];
    amount.set(t, (amount.get(t) ?? 0) + h.value);
    earmarked.set(t, (earmarked.get(t) ?? 0) + h.earmarked);
  }
  const has = (k: AssetKind) => holdings.some((h) => h.kind === k && h.value);
  return {
    total: sumOf(holdings),
    tiers: TIERS.flatMap((tier) => {
      const a = amount.get(tier) ?? 0;
      return a > 0
        ? [{ tier, amount: a, earmarked: earmarked.get(tier) ?? 0 }]
        : [];
    }),
    goldHaircut: has("preciousMetal"),
    breakPenalty: has("fixedDeposit") || has("recurringDeposit"),
  };
}

// ── Concentration risk (§11.6) ────────────────────────────────────────────

/** Kinds an employer stands behind: its name goes in the record's institution. */
export const EMPLOYER_KINDS: ReadonlySet<AssetKind> = new Set([
  "epf",
  "employerBenefit",
  "rsu",
]);
/** Kinds that are one issuer's listed equity. */
const EQUITY_KINDS: ReadonlySet<AssetKind> = new Set([
  "stock",
  "usStock",
  "rsu",
]);
/** The institution list stops here (UX §3.10: a short ranked list). */
export const MAX_INSTITUTIONS = 5;

export interface Exposure {
  name: string;
  amount: Paise;
  bps: number;
}

export interface Concentration {
  total: Paise;
  /** The largest employer, with every employer-backed kind it appears on. */
  employer: (Exposure & { kinds: AssetKind[] }) | null;
  /** The largest single-issuer equity position. */
  stock: Exposure | null;
  /** By institution, largest first, at most `MAX_INSTITUTIONS`. */
  institutions: Exposure[];
  /** Assets with no institution set, which the list can't place. */
  unnamed: Paise;
}

/** Groups by `key` (skipping undefined), keeping the first spelling as the name. */
function groupBy(
  holdings: readonly Holding[],
  key: (h: Holding) => string | undefined,
  name: (h: Holding) => string,
  total: Paise,
): (Exposure & { members: Holding[] })[] {
  const groups = new Map<string, Exposure & { members: Holding[] }>();
  for (const h of holdings) {
    const k = key(h);
    if (k === undefined) continue;
    const g = groups.get(k) ?? {
      name: name(h),
      amount: 0,
      bps: 0,
      members: [],
    };
    g.amount += h.value;
    g.members.push(h);
    groups.set(k, g);
  }
  return [...groups.values()]
    .filter((g) => g.amount > 0)
    .map((g) => ({ ...g, bps: shareBps(g.amount, total) }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

const plain = ({ name, amount, bps }: Exposure): Exposure => ({
  name,
  amount,
  bps,
});

export function concentration(holdings: readonly Holding[]): Concentration {
  const total = sumOf(holdings);
  const inst = (h: Holding) => h.institution?.toLowerCase();
  const employer = groupBy(
    holdings.filter((h) => EMPLOYER_KINDS.has(h.kind)),
    inst,
    (h) => h.institution ?? "",
    total,
  )[0];
  const stock = groupBy(
    holdings.filter((h) => EQUITY_KINDS.has(h.kind)),
    (h) => h.instrument,
    (h) => h.name,
    total,
  )[0];
  return {
    total,
    employer: employer
      ? {
          ...plain(employer),
          kinds: [...new Set(employer.members.map((h) => h.kind))],
        }
      : null,
    stock: stock ? plain(stock) : null,
    institutions: groupBy(holdings, inst, (h) => h.institution ?? "", total)
      .slice(0, MAX_INSTITUTIONS)
      .map(plain),
    unnamed: sumOf(holdings.filter((h) => !h.institution)),
  };
}

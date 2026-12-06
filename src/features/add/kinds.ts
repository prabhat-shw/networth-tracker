/**
 * What the add flow shows (UX.md §4.1): a label per kind and the bucket it sits in. Each
 * kind's own fields are in `fields.ts`.
 */
import type { AssetKind } from "@/domain/records/asset";
import {
  ASSET_PLACEMENT,
  BUCKETS,
  type Bucket,
  LIABILITY_PLACEMENT,
} from "@/domain/records/catalogue";
import { ASSET_LABEL, LIABILITY_LABEL } from "@/domain/records/kind-labels";
import type { LiabilityKind } from "@/domain/records/liability";

export const BUCKET_LABEL: Readonly<Record<Bucket, string>> = {
  cashBank: "Cash & Bank",
  deposits: "Deposits",
  investments: "Investments",
  retirement: "Retirement & Small Savings",
  property: "Property & Valuables",
  insurance: "Insurance",
  lendingLoans: "Lending & Loans",
};

export type KindOption =
  | { type: "asset"; kind: AssetKind; label: string; bucket: Bucket }
  | { type: "liability"; kind: LiabilityKind; label: string; bucket: Bucket };

export const KIND_OPTIONS: readonly KindOption[] = [
  ...Object.entries(ASSET_LABEL).map(([kind, label]) => ({
    type: "asset" as const,
    kind: kind as AssetKind,
    label,
    bucket: ASSET_PLACEMENT[kind as AssetKind].bucket,
  })),
  ...Object.entries(LIABILITY_LABEL).map(([kind, label]) => ({
    type: "liability" as const,
    kind: kind as LiabilityKind,
    label,
    bucket: LIABILITY_PLACEMENT[kind as LiabilityKind].bucket,
  })),
];

/** The option for a stored record's kind (edit opens straight at its form). */
export const optionFor = (kind: string) =>
  KIND_OPTIONS.find((o) => o.kind === kind);

export const optionsIn = (bucket: Bucket) =>
  KIND_OPTIONS.filter((o) => o.bucket === bucket);

/** Kinds whose label or bucket contains every word typed, in catalogue order. */
export function searchKinds(query: string): KindOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return KIND_OPTIONS.filter((o) => {
    const hay = `${o.label} ${BUCKET_LABEL[o.bucket]}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export { BUCKETS };
/** Moved to the domain so parsers can use them (ADR-0088); re-exported for the forms. */
export { parsePercent, parseRupees } from "@/domain/money";

/** Display only: an integer over 100 prints as its exact shortest decimal. */
export const bpsToPercent = (bps: number) => String(bps / 100);

/** Today as `YYYY-MM-DD` in the device's local zone (IST for this app's users). */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * The name each kind goes by (UX.md §4.1): the add form shows these, and the interim
 * spreadsheet's `Type` column uses the same words, so its importer maps through this table
 * (ADR-0088). Typed against the kind unions, so a new kind without a label fails to compile.
 */
import type { AssetKind } from "./asset";
import type { LiabilityKind } from "./liability";

export const ASSET_LABEL: Readonly<Record<AssetKind, string>> = {
  bankAccount: "Bank account",
  cash: "Cash in hand",
  wallet: "UPI / wallet balance",
  foreignBank: "Foreign bank account",
  fixedDeposit: "Fixed deposit",
  recurringDeposit: "Recurring deposit",
  mutualFund: "Mutual fund",
  stock: "Indian stocks",
  bond: "Bonds / SGB",
  unlisted: "Unlisted shares",
  crypto: "Crypto",
  usStock: "US stocks",
  rsu: "RSU / ESPP",
  ppf: "PPF",
  epf: "EPF / VPF",
  nps: "NPS",
  sukanyaSamriddhi: "Sukanya Samriddhi",
  smallSavings: "NSC / KVP / SCSS",
  employerBenefit: "Gratuity / superannuation",
  realEstate: "Real estate",
  vehicle: "Vehicle",
  preciousMetal: "Gold / silver",
  valuable: "Other valuable",
  insurance: "Life insurance policy",
  moneyLent: "Money lent",
  securityDeposit: "Security deposit",
  reimbursement: "Reimbursement due",
  chitFund: "Chit fund",
  p2pLending: "P2P lending",
};

export const LIABILITY_LABEL: Readonly<Record<LiabilityKind, string>> = {
  loan: "Loan",
  creditCard: "Credit card",
  borrowing: "Borrowed from family / friends",
};

export type KindRef =
  | { type: "asset"; kind: AssetKind }
  | { type: "liability"; kind: LiabilityKind };

/** Spacing and case don't matter: "mutual  FUND" is "Mutual fund". */
const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

const BY_NAME = new Map<string, KindRef>();
for (const [kind, label] of Object.entries(ASSET_LABEL)) {
  const ref = { type: "asset", kind: kind as AssetKind } as const;
  BY_NAME.set(norm(label), ref).set(norm(kind), ref);
}
for (const [kind, label] of Object.entries(LIABILITY_LABEL)) {
  const ref = { type: "liability", kind: kind as LiabilityKind } as const;
  BY_NAME.set(norm(label), ref).set(norm(kind), ref);
}

/** A kind by its label or its key (`mutualFund`), or `undefined` if neither matches. */
export const kindByLabel = (text: string): KindRef | undefined =>
  BY_NAME.get(norm(text));

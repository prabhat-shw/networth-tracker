import { formatINR, type Paise } from "@/domain/money";
import { type Lens, lensAmount, type Owner } from "@/domain/networth";
import type { Valuation } from "@/domain/prices/valuation";

/** What a valuation says is still owed on the record: a won chit's instalments, else 0. */
export const owedOf = (v: Valuation | undefined): Paise =>
  v?.source === "estimated" ? (v.owed ?? 0) : 0;

/**
 * Under a won chit's ₹0 row in Lending (#315, ADR-0121): what is left to pay, in the lens,
 * and where it counts. Nothing for any other record.
 */
export function ChitWonNote({
  valued,
  owners,
  lens,
}: {
  valued: Valuation | undefined;
  owners: readonly Owner[];
  lens: Lens;
}) {
  const owed = owedOf(valued);
  if (owed <= 0) return null;
  return (
    <span className="block text-xs text-neutral-500">
      Won · {formatINR(lensAmount(owed, owners, lens))} of instalments left,
      under Loans & Debts
    </span>
  );
}

"use client";

/**
 * Pre-tax vs post-tax net worth (#28, ADR-0082). One toggle per device, like the lens: Home
 * and Insights read the same choice. Memory only, back to pre-tax on lock. The tax figure is
 * an estimate worked out on this device from tax lots; it is never tax advice.
 */
import { create } from "zustand";
import { formatINR, type Paise } from "@/domain/money";
import { categoryOf, type Universe } from "@/domain/prices/universe";
import type { Valuation } from "@/domain/prices/valuation";
import type { AssetData } from "@/domain/records/asset";
import type { Entry } from "@/domain/records/typed";
import {
  estimateTax,
  type TaxEstimate,
  type TaxHolding,
  type TaxLine,
} from "@/domain/tax/capital-gains";
import { type KeySession, keySession } from "@/features/lock/key-session";

interface PostTaxState {
  postTax: boolean;
  setPostTax: (on: boolean) => void;
}

export const usePostTaxStore = create<PostTaxState>((set) => ({
  postTax: false,
  setPostTax: (postTax) => set({ postTax }),
}));

/** Back to pre-tax whenever `session` locks; returns the unsubscribe. */
export function resetPostTaxOnLock(
  session: Pick<KeySession, "state" | "subscribe">,
): () => void {
  return session.subscribe(() => {
    if (session.state().status === "locked")
      usePostTaxStore.setState({ postTax: false });
  });
}

resetPostTaxOnLock(keySession);

/**
 * The estimate for readable assets, each at today's valuation (else its manual value). A fund
 * listed in the cached AMFI universe takes its tax class from the scheme category (ADR-0104).
 */
export function taxEstimateOf(
  assets: readonly Entry<AssetData>[],
  valuations: ReadonlyMap<string, Valuation>,
  today: string,
  amfi?: Universe,
): TaxEstimate | null {
  const holdings: TaxHolding[] = [];
  for (const e of assets)
    if (e.result.status === "ok") {
      const data = e.result.value;
      const category =
        amfi && data.kind === "mutualFund" && data.instrument.source === "amfi"
          ? categoryOf(amfi, data.instrument.code)
          : undefined;
      holdings.push({
        data,
        value: valuations.get(e.id)?.value ?? data.value,
        category,
      });
    }
  return estimateTax(holdings, today);
}

/** Tax for a lens: "household" or a member id. */
export const taxFor = (estimate: TaxEstimate, lens: string): Paise =>
  lens === "household" ? estimate.total : (estimate.byMember.get(lens) ?? 0);

/** Pre-tax · Post-tax. Switching only re-does arithmetic; nothing is fetched. */
export function TaxToggle() {
  const postTax = usePostTaxStore((s) => s.postTax);
  const setPostTax = usePostTaxStore((s) => s.setPostTax);
  const option = (on: boolean, label: string) => (
    <button
      type="button"
      aria-pressed={postTax === on}
      onClick={() => setPostTax(on)}
      className="shrink-0 rounded px-3 py-1 aria-pressed:bg-white aria-pressed:font-medium aria-pressed:shadow-sm dark:aria-pressed:bg-neutral-700"
    >
      {label}
    </button>
  );
  return (
    <fieldset
      aria-label="Before or after tax"
      className="m-0 flex gap-1 self-center rounded-md border-0 bg-neutral-100 p-1 text-xs dark:bg-neutral-900"
    >
      {option(false, "Pre-tax")}
      {option(true, "Post-tax (estimate)")}
    </fieldset>
  );
}

const pct = (bps: number) => `${bps / 100}%`;

/** The caveat every post-tax figure carries. */
export function TaxCaveat({ estimate }: { estimate: TaxEstimate }) {
  return (
    <p className="text-xs text-neutral-500">
      An estimate of capital-gains tax if everything priced were sold today,
      under FY {estimate.fy} rules
      {estimate.carried ? " (last year's table, not yet updated)" : ""}, with
      slab-rate gains at {pct(estimate.slabBps)} plus cess.{" "}
      {estimate.withoutLots > 0 &&
        `${estimate.withoutLots === 1 ? "1 holding has" : `${estimate.withoutLots} holdings have`} no tax lots, so no tax is counted on ${estimate.withoutLots === 1 ? "it" : "them"}. `}
      Not tax advice.
    </p>
  );
}

const CLASS: Record<TaxLine["cls"], string> = {
  equity: "Shares and equity funds",
  debt: "Debt funds",
  other: "Foreign shares, gold and overseas funds",
  vda: "Crypto",
};

export const lineLabel = (l: TaxLine) =>
  l.cls === "vda"
    ? CLASS.vda
    : `${CLASS[l.cls]}, ${l.term === "long" ? "long-term" : "short-term"}`;

const rateLabel = (l: TaxLine, slabBps: number) =>
  `${formatINR(l.gain)} gain at ${l.rate === "slab" ? `slab, ${pct(slabBps)}` : pct(l.rate)}${l.exemption > 0 ? ` over ${formatINR(l.exemption)} a person` : ""}`;

/**
 * Insights, "After tax": the household's net worth before or after the estimated tax (the
 * shared toggle), and the tax by class and term.
 */
export function PostTaxCard({
  estimate,
  net,
}: {
  estimate: TaxEstimate | null;
  net: Paise;
}) {
  const postTax = usePostTaxStore((s) => s.postTax);
  if (!estimate)
    return (
      <p className="text-sm text-neutral-500">
        The tax rules on this device don't cover today's date yet.
      </p>
    );
  return (
    <>
      <TaxToggle />
      <p className="text-center">
        <span className="block text-sm text-neutral-500">
          {postTax ? "Household, after tax" : "Household, before tax"}
        </span>
        <span className="text-2xl font-semibold tabular-nums">
          {formatINR(postTax ? net - estimate.total : net)}
        </span>
      </p>
      {estimate.covered === 0 ? (
        <p className="text-sm text-neutral-500">
          Add tax lots (units, cost and date) to a fund or share to see what
          selling it would cost in tax.
        </p>
      ) : (
        <dl
          aria-label="Tax by class"
          className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums"
        >
          {estimate.lines.map((l) => (
            <div key={`${l.cls}:${l.term}`} className="contents">
              <dt>
                {lineLabel(l)}{" "}
                <span className="text-neutral-500">
                  ({rateLabel(l, estimate.slabBps)})
                </span>
              </dt>
              <dd className="text-right">{formatINR(l.tax)}</dd>
            </div>
          ))}
          <dt className="font-semibold">Estimated tax</dt>
          <dd className="text-right font-semibold">
            {formatINR(estimate.total)}
          </dd>
        </dl>
      )}
      <TaxCaveat estimate={estimate} />
    </>
  );
}

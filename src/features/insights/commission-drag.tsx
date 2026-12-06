"use client";

import { useEffect, useState } from "react";
import {
  commissionDrag,
  type DragHolding,
} from "@/domain/insights/commission-drag";
import { formatINR } from "@/domain/money";
import { type Universe, universe } from "@/domain/prices/universe";

export type BaselineState =
  | { status: "loading" }
  | { status: "ok"; universe: Universe }
  | { status: "unavailable" };

/**
 * The oldest stored AMFI file (ADR-0085): one fixed request, the same whole public universe
 * for every household, so it names no fund and no purchase date. Fetched only when Insights
 * opens; the browser revalidates it with its ETag.
 */
export function useAmfiBaseline(): BaselineState {
  const [state, setState] = useState<BaselineState>({ status: "loading" });
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch("/api/prices/universe/amfi/oldest", {
          credentials: "same-origin",
        });
        if (!res.ok) throw new Error(String(res.status));
        const u = universe.parse(await res.json());
        if (live) setState({ status: "ok", universe: u });
      } catch {
        if (live) setState({ status: "unavailable" });
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return state;
}

const longDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="text-sm text-neutral-500">{children}</p>
);

/**
 * "Regular vs direct" (#29, UX.md §3.10): what each regular-plan fund has cost against its
 * direct twin since the app has NAVs for both. Household figures, an estimate.
 */
export function CommissionDrag({
  holdings,
  today,
  baseline,
}: {
  holdings: readonly DragHolding[];
  /** Today's AMFI universe from the device's price cache. */
  today: Universe | undefined;
  baseline: BaselineState;
}) {
  if (baseline.status === "loading") return <Note>Loading NAV history…</Note>;
  if (baseline.status === "unavailable" || !today)
    return <Note>Couldn't load mutual fund NAVs. Try again when online.</Note>;
  const result = commissionDrag(holdings, today, baseline.universe);
  if (result.status === "none")
    return (
      <Note>
        None of your mutual funds is a regular plan, so no commission is being
        paid. Nothing to compare.
      </Note>
    );
  if (result.status === "short")
    return (
      <Note>
        Come back from {longDate(result.readyOn)}. Comparing a regular plan with
        its direct twin needs a month of NAVs for both.
      </Note>
    );
  const { lines, total, baseline: from, unpaired } = result.drag;
  return (
    <>
      {lines.length > 0 && (
        <p className="text-sm">
          Your regular plans have cost{" "}
          <span className="font-semibold tabular-nums">
            {formatINR(Math.max(total, 0))}
          </span>{" "}
          since {longDate(from)}, compared with the same money in the direct
          plan.
        </p>
      )}
      <ul className="flex flex-col gap-1 text-sm">
        {lines.map((l) => (
          <li key={l.id} className="flex justify-between gap-4">
            <span className="min-w-0">
              <span className="block truncate">{l.name}</span>
              <span className="block truncate text-xs text-neutral-500">
                vs {l.twin}
                {l.since > from ? `, since ${longDate(l.since)}` : ""}
              </span>
            </span>
            <span className="tabular-nums font-medium">
              {formatINR(l.drag)}
            </span>
          </li>
        ))}
      </ul>
      {unpaired > 0 && (
        <p className="text-xs text-neutral-500">
          {unpaired === 1
            ? "One regular fund has"
            : `${unpaired} regular funds have`}{" "}
          no direct twin in AMFI's list, or no NAV for both dates, so{" "}
          {unpaired === 1 ? "it isn't" : "they aren't"} counted.
        </p>
      )}
      <p className="text-xs text-neutral-500">
        A regular plan pays your distributor a commission out of the fund every
        day, through a higher expense ratio. A direct plan of the same scheme
        doesn't, so its NAV grows a little faster. This is the gap between the
        two NAVs, applied to the units you hold, counted only from{" "}
        {longDate(from)}, when this app's NAV history starts. It is an estimate,
        before any tax or exit load on switching.
      </p>
    </>
  );
}

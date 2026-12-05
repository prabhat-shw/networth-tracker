"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { lacksNominee, nomineeGaps } from "@/domain/insights/nominees";
import type { Holding } from "@/domain/insights/shape";
import { formatINR, type Paise } from "@/domain/money";
import type { AssetKind } from "@/domain/records/asset";
import { Card } from "./snapshot-cards";

/**
 * Dismissed nominee alerts (#31, ADR-0084): record ids on this device only. An id is random
 * and says nothing about the asset, so it may sit in plain localStorage; it never syncs.
 */
export const NOMINEE_DISMISSED_KEY = "nwt.nomineeDismissed";
const CHANGED = "nwt:nominee-dismissed";

const read = (): string => {
  try {
    return localStorage.getItem(NOMINEE_DISMISSED_KEY) ?? "[]";
  } catch {
    return "[]";
  }
};
const write = (ids: readonly string[]) => {
  try {
    localStorage.setItem(NOMINEE_DISMISSED_KEY, JSON.stringify(ids));
  } catch {
    // Storage off: the dismissal lasts until the page reloads.
  }
  window.dispatchEvent(new Event(CHANGED));
};
const subscribe = (on: () => void) => {
  window.addEventListener("storage", on);
  window.addEventListener(CHANGED, on);
  return () => {
    window.removeEventListener("storage", on);
    window.removeEventListener(CHANGED, on);
  };
};

export function useNomineeDismissals() {
  const raw = useSyncExternalStore(subscribe, read, () => "[]");
  const ids = useMemo(() => {
    try {
      const list: unknown = JSON.parse(raw);
      return new Set(
        Array.isArray(list)
          ? list.filter((x): x is string => typeof x === "string")
          : [],
      );
    } catch {
      return new Set<string>();
    }
  }, [raw]);
  return {
    dismissed: ids as ReadonlySet<string>,
    dismiss: (id: string) => write([...ids, id]),
    restore: () => write([]),
  };
}

/** The Accounts row badge: shown while the asset names no nominee and isn't dismissed. */
export function NomineeChip({
  id,
  asset,
  value,
}: {
  id: string;
  asset: { kind: AssetKind; includeInNetWorth: boolean; nominees?: unknown[] };
  value: Paise;
}) {
  const { dismissed } = useNomineeDismissals();
  if (!lacksNominee(asset, value, dismissed, id)) return null;
  return (
    <span className="mr-1 inline-block rounded bg-amber-100 px-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200">
      No nominee
    </span>
  );
}

const pctOf = (bps: number) => `${(bps / 100).toFixed(bps < 1_000 ? 1 : 0)}%`;

/** Insights hygiene card: un-nominated assets, largest first, each dismissible. */
export function NomineeGaps({ holdings }: { holdings: readonly Holding[] }) {
  const { dismissed, dismiss, restore } = useNomineeDismissals();
  const g = nomineeGaps(holdings, dismissed);
  return (
    <Card title="Nominees">
      {g.items.length === 0 ? (
        <p className="text-sm text-neutral-500">
          {g.dismissed > 0
            ? "No other asset is missing a nominee."
            : "Every asset that can take a nominee has one."}
        </p>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-medium tabular-nums">
              {formatINR(g.total)}
            </span>{" "}
            has no nominee recorded. Without one, your family may need a
            succession certificate to claim it.
          </p>
          <ul className="flex flex-col gap-2 text-sm">
            {g.items.map((i) => (
              <li
                key={i.id}
                className="flex items-center justify-between gap-4"
              >
                <span className="flex flex-col">
                  <span className="font-medium">{i.name}</span>
                  <span className="text-xs text-neutral-500 tabular-nums">
                    {formatINR(i.value)} · {pctOf(i.bps)} of assets
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => dismiss(i.id)}
                  aria-label={`Dismiss ${i.name}`}
                  className="text-xs underline"
                >
                  Dismiss
                </button>
              </li>
            ))}
          </ul>
          {g.more > 0 && (
            <p className="text-xs text-neutral-500">And {g.more} more.</p>
          )}
          <Link href="/accounts" className="text-xs underline">
            Add nominees on Accounts
          </Link>
        </>
      )}
      {g.dismissed > 0 && (
        <p className="text-xs text-neutral-500">
          {g.dismissed} dismissed on this device.{" "}
          <button type="button" onClick={restore} className="underline">
            Show again
          </button>
        </p>
      )}
    </Card>
  );
}

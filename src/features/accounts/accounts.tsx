"use client";

import Link from "next/link";
import { useState } from "react";
import { formatINR, type Paise } from "@/domain/money";
import { lensAmount, netWorthValue } from "@/domain/networth";
import type { AssetData } from "@/domain/records/asset";
import {
  ASSET_PLACEMENT,
  type Bucket,
  LIABILITY_PLACEMENT,
  SECTIONS,
  type Section,
} from "@/domain/records/catalogue";
import type { ReadResult } from "@/domain/records/evolution";
import type { LiabilityData } from "@/domain/records/liability";
import { FORMER_MEMBER } from "@/domain/records/member";
import { AddAnything } from "@/features/add/add-anything";
import { BUCKET_LABEL, optionFor } from "@/features/add/kinds";
import { AllocationStrip } from "@/features/allocations/allocation-editor";
import { NomineeChip } from "@/features/insights/nominee-gaps";
import { LensBar, useLens } from "@/features/lens/lens-bar";
import {
  showsCaption,
  ValuationCaption,
} from "@/features/prices/price-caption";
import { useHouseholdSync } from "@/features/sync/sync-provider";
import {
  useAssets,
  useLiabilities,
  useMembers,
  useValuations,
} from "@/features/sync/typed-records";
import { TransactionsSheet } from "@/features/transactions/transactions-sheet";
import { ownershipBadge } from "./badge";
import { BrokenRows } from "./broken-rows";
import { ChitWonNote, owedOf } from "./chit-owed";
import { RsuNotes } from "./rsu-vests";

export const SECTION_LABEL: Readonly<Record<Section, string>> = {
  cashBank: "Cash & Bank",
  deposits: "Deposits",
  investments: "Investments",
  retirement: "Retirement & Small Savings",
  foreign: "Foreign",
  property: "Property & Valuables",
  insurance: "Insurance",
  lending: "Lending",
  loans: "Loans & Debts",
};

type Data = AssetData | LiabilityData;
interface Row {
  id: string;
  side: "asset" | "liability";
  data: Data;
  /** A won chit's instalments still to pay (#315, ADR-0121): listed under Loans & Debts. */
  owed?: Paise;
}

const sectionOf = (r: Row): Section =>
  r.owed !== undefined
    ? "loans"
    : r.side === "asset"
      ? ASSET_PLACEMENT[(r.data as AssetData).kind].section
      : LIABILITY_PLACEMENT[(r.data as LiabilityData).kind].section;

const bucketOf = (r: Row): Bucket =>
  r.side === "asset"
    ? ASSET_PLACEMENT[(r.data as AssetData).kind].bucket
    : LIABILITY_PLACEMENT[(r.data as LiabilityData).kind].bucket;

/** A `#key=value` from the address fragment, which the browser never sends anywhere. */
const fromHash = (key: string): string | undefined =>
  typeof window === "undefined"
    ? undefined
    : (new URLSearchParams(window.location.hash.slice(1)).get(key) ??
      undefined);

const cell = "px-2 py-2 align-top";
const wide = `${cell} hidden sm:table-cell`;

/**
 * Accounts (UX.md §3.4): every asset and liability, one section per schema category. Empty
 * sections stay visible so the taxonomy is learnable; a record this build can't read is its
 * own error row and never hides the rest. Tapping a name opens its edit form (#136). Under a
 * member's lens (ADR-0071 §1) only what they own is listed, at their share (ADR-0055).
 * `bucket` (Home's composition bar, #194) lists one bucket only, with a way back to all.
 * Insights card actions (#227, ADR-0089) arrive as `#q=` (starts the search) or `#edit=<id>`
 * (opens that record's form): a fragment, so a holding's name never reaches the server.
 */
export function Accounts({ bucket }: { bucket?: Bucket } = {}) {
  const me = useHouseholdSync()?.userId ?? "";
  const profiles = useMembers();
  const assets = useAssets();
  const liabilities = useLiabilities();
  const valuations = useValuations();
  const { lens } = useLens();
  const [query, setQuery] = useState(() => fromHash("q") ?? "");
  const [edit] = useState(() => fromHash("edit"));
  // Priced holdings are worth their market value now; everything else its entered value.
  const worth = (r: Row) =>
    lensAmount(
      r.owed ?? valuations.get(r.id)?.value ?? r.data.value,
      r.data.owners,
      lens,
    );
  const inLens = (r: Row) =>
    lens === "household" ||
    r.data.owners.some((o) => o.memberId === lens.memberId && o.shareBps > 0);

  const rows: Row[] = [];
  const broken: { id: string; result: ReadResult<unknown> }[] = [];
  for (const [side, list] of [
    ["asset", assets],
    ["liability", liabilities],
  ] as const)
    for (const e of list) {
      if (e.result.status === "ok")
        rows.push({ id: e.id, side, data: e.result.value });
      else broken.push(e);
    }
  for (const r of [...rows]) {
    const owed = owedOf(valuations.get(r.id));
    if (owed > 0) rows.push({ ...r, side: "liability", owed });
  }

  if (rows.length === 0 && broken.length === 0)
    return (
      <section
        aria-label="Accounts"
        className="flex flex-col items-center gap-3 rounded-lg border border-neutral-200 p-6 text-center dark:border-neutral-800"
      >
        <p className="font-medium">Nothing added yet</p>
        <AddAnything label="Add your first account" />
      </section>
    );

  const nameOf = (id: string) => profiles.get(id)?.name ?? FORMER_MEMBER;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (r: Row) => {
    const hay =
      `${r.data.name} ${r.data.institution ?? ""} ${optionFor(r.data.kind)?.label ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const shown = rows.filter(
    (r) => inLens(r) && matches(r) && (!bucket || bucketOf(r) === bucket),
  );
  const narrowed = words.length > 0 || bucket !== undefined;

  return (
    <section aria-label="Accounts" className="flex w-full flex-col gap-4">
      <LensBar />
      <div className="flex gap-2">
        <input
          type="search"
          aria-label="Search accounts"
          placeholder="Search accounts…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1 rounded-md border border-neutral-300 px-2 py-1 dark:border-neutral-700"
        />
        <AddAnything />
      </div>
      {bucket && (
        <p className="text-sm">
          Showing {BUCKET_LABEL[bucket]} only ·{" "}
          <Link href="/accounts" className="underline">
            Show all
          </Link>
        </p>
      )}
      {broken.length > 0 && <BrokenRows entries={broken} />}
      {words.length > 0 && shown.length === 0 && (
        <p className="text-sm text-neutral-500">No accounts match.</p>
      )}
      {SECTIONS.map((section) => {
        const list = shown.filter((r) => sectionOf(r) === section);
        if (narrowed && list.length === 0) return null;
        const total = list.reduce((t, r) => t + worth(r), 0);
        return (
          <details key={section} open className="group">
            <summary className="flex cursor-pointer justify-between border-b border-neutral-200 py-1 text-sm font-semibold dark:border-neutral-800">
              <span>
                <span>{SECTION_LABEL[section]}</span>{" "}
                <span className="font-normal text-neutral-500">
                  {list.length}
                </span>
              </span>
              {list.length > 0 && <span>{formatINR(total)}</span>}
            </summary>
            {list.length === 0 ? (
              <p className="py-2 text-sm text-neutral-500">Nothing here yet</p>
            ) : (
              <table
                aria-label={SECTION_LABEL[section]}
                className="w-full text-sm"
              >
                <thead className="sr-only sm:not-sr-only">
                  <tr className="text-left text-xs text-neutral-500">
                    <th className={cell}>Name</th>
                    <th className={wide}>Institution</th>
                    <th className={`${cell} text-right`}>Value</th>
                    <th className={wide}>As of</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => {
                    const badge = ownershipBadge(r.data.owners, me, nameOf);
                    const value = worth(r);
                    const valued = valuations.get(r.id);
                    return (
                      <tr
                        key={r.owed === undefined ? r.id : `${r.id}-owed`}
                        className="border-b border-neutral-100 dark:border-neutral-900"
                      >
                        <td className={cell}>
                          <AddAnything
                            label={
                              r.owed === undefined
                                ? r.data.name
                                : `${r.data.name} · instalments left`
                            }
                            startOpen={r.id === edit}
                            editing={{
                              id: r.id,
                              data: r.data as unknown as Record<
                                string,
                                unknown
                              >,
                            }}
                          />
                          {r.side === "asset" && (
                            <NomineeChip
                              id={r.id}
                              asset={r.data as AssetData}
                              value={valued?.value ?? netWorthValue(r.data)}
                            />
                          )}
                          {badge && (
                            <span className="block text-xs text-neutral-500">
                              {badge}
                            </span>
                          )}
                          {r.data.kind === "rsu" && (
                            <RsuNotes id={r.id} data={r.data} />
                          )}
                          {r.side === "asset" && (
                            <ChitWonNote
                              valued={valued}
                              owners={r.data.owners}
                              lens={lens}
                            />
                          )}
                          {r.owed === undefined && (
                            <>
                              <AllocationStrip
                                recordId={r.id}
                                allocations={r.data.allocations}
                                value={valued?.value ?? netWorthValue(r.data)}
                              />
                              <TransactionsSheet
                                accountId={r.id}
                                name={r.data.name}
                              />
                            </>
                          )}
                        </td>
                        <td className={wide}>{r.data.institution}</td>
                        <td className={`${cell} text-right tabular-nums`}>
                          {formatINR(value)}
                          {showsCaption(valued) && (
                            <span className="block sm:hidden">
                              <ValuationCaption v={valued} />
                            </span>
                          )}
                        </td>
                        <td className={wide}>
                          <ValuationCaption
                            v={valued}
                            enteredOn={r.data.asOf}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </details>
        );
      })}
    </section>
  );
}

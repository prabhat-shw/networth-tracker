"use client";

import Link from "next/link";
import { type ReactNode, useId, useState } from "react";
import { NetWorthHero, type NetWorthSummary, useNetWorth } from "./net-worth";
import { Nudges } from "./nudges";
import { CompositionBar, Delta, Sparkline, useOverview } from "./overview";
import { SyncIndicator } from "./sync-status";

/**
 * Home after sign-in (UX.md §3.2, ADR-0059): the sync indicator, then the net-worth hero with
 * its lens toggle, month delta, sparkline, composition and nudges (#194), or the first-run
 * zero-state until the household adds anything. It fits one phone screen (#34): one nudge
 * shows, the rest behind "N more"; on desktop hero, trend and composition share a row and
 * the nudges become a rail. The household panel is behind a
 * secondary "Invite a member" action, so inviting reads as optional. The panel and the add
 * flow are passed in, so Home knows nothing about keys or invites.
 */
export function Home({
  household,
  add,
  addMore,
}: {
  household: ReactNode;
  /** The first-run "Add anything" trigger (#135); without it the CTA reads "Coming soon". */
  add?: ReactNode;
  /** The trigger under the hero once something exists. */
  addMore?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const summary = useNetWorth();
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-4 text-center lg:max-w-6xl">
      <SyncIndicator />
      {summary.empty ? (
        <ZeroState add={add} />
      ) : (
        <Dashboard summary={summary} addMore={addMore} />
      )}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="text-sm underline"
      >
        Invite a member
      </button>
      {open && (
        <div id={panelId} className="w-full text-left">
          {household}
        </div>
      )}
      <nav className="flex gap-4 text-sm">
        <Link href="/accounts" className="underline">
          Accounts
        </Link>
        <Link href="/goals" className="underline">
          Goals
        </Link>
        <Link href="/insights" className="underline">
          Insights
        </Link>
        <Link href="/settings" className="underline">
          Settings
        </Link>
      </nav>
    </div>
  );
}

/** Hero, trend and composition, then nudges: stacked on a phone, a row and a rail on desktop. */
function Dashboard({
  summary,
  addMore,
}: {
  summary: NetWorthSummary;
  addMore?: ReactNode;
}) {
  const o = useOverview();
  return (
    <>
      <div className="grid w-full gap-3 lg:grid-cols-[1fr_18rem] lg:gap-4">
        <div className="grid gap-3 lg:grid-cols-3 lg:items-start lg:gap-4">
          <NetWorthHero
            summary={summary}
            delta={<Delta delta={o.trend.delta} />}
          />
          <Sparkline points={o.trend.points} />
          <CompositionBar parts={o.composition} />
        </div>
        <Nudges items={o.nudges} />
      </div>
      {addMore}
    </>
  );
}

/** First run (UX.md §3.2 empty): an explicit CTA, not just the add button elsewhere. */
function ZeroState({ add }: { add?: ReactNode }) {
  return (
    <section
      aria-label="Net worth"
      className="flex w-full flex-col items-center gap-3 rounded-lg border border-neutral-200 p-6 dark:border-neutral-800"
    >
      <p className="text-base font-medium">
        Your household net worth will show up here
      </p>
      {add ?? (
        <>
          <button
            type="button"
            disabled
            className="rounded-md bg-neutral-900 px-3 py-2 font-medium text-white opacity-50 dark:bg-white dark:text-neutral-900"
          >
            Add your first account
          </button>
          <p className="text-xs text-neutral-500">Coming soon.</p>
        </>
      )}
    </section>
  );
}

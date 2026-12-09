"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FORMER_MEMBER } from "@/domain/records/member";
import { istDate } from "@/domain/records/snapshot";
import type { SuccessionData } from "@/domain/records/succession";
import { printAccounts } from "@/domain/succession/print";
import { useInlinePanel } from "@/features/dialog/use-inline-panel";
import {
  useMembers,
  useRecordWriter,
  useTypedRecords,
} from "@/features/sync/typed-records";
import { PrintView } from "./print-view";

/** The tab title while printing, which browsers put in the page header (ADR-0097 §6). */
export const PRINT_TITLE = "Household note";

function Confirm({
  withAccounts,
  setWithAccounts,
  onPrint,
  onCancel,
}: {
  withAccounts: boolean;
  setWithAccounts: (v: boolean) => void;
  onPrint: () => void;
  onCancel: () => void;
}) {
  const panel = useInlinePanel<HTMLDivElement>();
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Print your note"
      className="flex flex-col gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950"
    >
      <p>
        A printed copy isn't encrypted. Anyone who finds it can read it. Keep it
        with your will or in a locker, and shred old copies. Pick a printer or
        Save as PDF, not a cloud destination.
      </p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={withAccounts}
          onChange={(e) => setWithAccounts(e.target.checked)}
          className="h-4 w-4"
        />
        Add my accounts (no balances)
      </label>
      <div className="flex gap-3">
        <button type="button" onClick={onCancel} className="underline">
          Cancel
        </button>
        <button
          type="button"
          onClick={onPrint}
          className="rounded-md bg-neutral-900 px-3 py-2 font-medium text-white dark:bg-white dark:text-neutral-900"
        >
          Print now
        </button>
      </div>
    </div>
  );
}

/**
 * **Print** for your own packet (#248, ADR-0097 §6): an inline confirm, then `window.print()`
 * on a print-only view mounted for that moment alone, under a generic title. Nothing is sent;
 * afterwards `printedOn` is saved, sealed like any edit. It prints the last saved version.
 */
export function PrintConfirm({
  id,
  data,
}: {
  id: string;
  data: SuccessionData;
}) {
  const typed = useTypedRecords();
  const profiles = useMembers();
  const { save } = useRecordWriter();
  const [open, setOpen] = useState(false);
  const [withAccounts, setWithAccounts] = useState(false);
  const [printing, setPrinting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const author = profiles.get(data.memberId)?.name ?? "me";
  const accounts = useMemo(
    () =>
      withAccounts
        ? printAccounts(
            typed,
            data.memberId,
            (m) => profiles.get(m)?.name ?? FORMER_MEMBER,
          )
        : undefined,
    [withAccounts, typed, data.memberId, profiles],
  );

  // Runs once the print view is in the page: print, then record the date.
  useEffect(() => {
    if (!printing) return;
    const title = document.title;
    document.title = PRINT_TITLE;
    try {
      window.print();
    } finally {
      document.title = title;
    }
    setPrinting(null);
    save("succession", { ...data, printedOn: printing }, id).catch(() =>
      setError("Printed, but couldn't save the print date."),
    );
  }, [printing, data, id, save]);

  return (
    <div className="flex flex-col gap-2">
      {open ? (
        <Confirm
          withAccounts={withAccounts}
          setWithAccounts={setWithAccounts}
          onCancel={() => setOpen(false)}
          onPrint={() => {
            setOpen(false);
            setPrinting(istDate(new Date()));
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
          className="self-start underline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Print
        </button>
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      {printing &&
        createPortal(
          <PrintView
            author={author}
            data={data}
            printedOn={printing}
            accounts={accounts}
          />,
          document.body,
        )}
    </div>
  );
}

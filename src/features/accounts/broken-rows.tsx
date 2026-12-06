"use client";

import { useState } from "react";
import type { ReadResult } from "@/domain/records/evolution";
import { useRecordWriter } from "@/features/sync/typed-records";

/** One placeholder per unreadable record (UX §3.4 error row): say why, offer Remove. */
export function BrokenRows({
  entries,
}: {
  entries: readonly { id: string; result: ReadResult<unknown> }[];
}) {
  const { remove } = useRecordWriter();
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <ul className="flex flex-col gap-2">
      {entries.map((e) => (
        <li
          key={e.id}
          className="flex items-center justify-between gap-2 rounded-md border border-red-400 px-3 py-2 text-sm"
        >
          <span>
            {e.result.status === "too-new"
              ? "Needs a newer app version"
              : "Couldn't load this record"}
          </span>
          {e.result.status !== "too-new" &&
            (confirming === e.id ? (
              <button
                type="button"
                onClick={() => remove(e.id)}
                className="text-red-600 underline"
              >
                Yes, remove it
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(e.id)}
                className="underline"
              >
                Remove
              </button>
            ))}
        </li>
      ))}
    </ul>
  );
}

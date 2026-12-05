"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { GoalData } from "@/domain/records/goal";
import { GoalForm, primary } from "./goal-form";

/** Add or edit a goal (#139, ADR-0060) in the same native `<dialog>` as Add anything. */
export function GoalDialog({
  label = "Add a goal",
  editing,
}: {
  label?: string;
  editing?: { id: string; data: GoalData };
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
  }, [open]);
  const close = () => setOpen(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={editing ? "text-left font-medium underline" : primary}
      >
        {label}
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClose={close}
        className="m-0 mt-auto max-h-[90dvh] w-full max-w-none rounded-t-xl bg-white p-4 text-neutral-900 backdrop:bg-black/40 sm:m-auto sm:max-w-lg sm:rounded-xl dark:bg-neutral-900 dark:text-neutral-100"
      >
        {open && (
          <div className="flex flex-col gap-4">
            <header className="flex items-center gap-2">
              <h2 id={titleId} className="flex-1 text-lg font-semibold">
                {editing ? "Edit goal" : "New goal"}
              </h2>
              <button type="button" onClick={close} aria-label="Close">
                ✕
              </button>
            </header>
            <GoalForm editing={editing} onDone={close} />
          </div>
        )}
      </dialog>
    </>
  );
}

"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { claims } from "@/domain/earmarks";
import type { Paise } from "@/domain/money";
import type { Allocation } from "@/domain/records/common";
import { taggedPercent } from "@/features/accounts/badge";
import { EditorForm, useGoalNames } from "./allocation-form";

/**
 * The allocation editor sheet (UX.md §2.2, #196): one row per tagged goal, a percent slider
 * or a fixed amount, "Add goal tag", and a live remainder chip. `focusGoalId` pre-scopes it
 * to the goal it was opened from. The trigger is `children`, or a text button.
 */
export function AllocationEditor({
  recordId,
  label,
  focusGoalId,
  children,
}: {
  recordId: string;
  label: string;
  focusGoalId?: string;
  children?: ReactNode;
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
        aria-label={label}
        onClick={() => setOpen(true)}
        className={children ? "block w-full text-left" : "text-sm underline"}
      >
        {children ?? "Edit allocation"}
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
                Goal allocation
              </h2>
              <button type="button" onClick={close} aria-label="Close">
                ✕
              </button>
            </header>
            <EditorForm
              recordId={recordId}
              focusGoalId={focusGoalId}
              onDone={close}
            />
          </div>
        )}
      </dialog>
    </>
  );
}

/**
 * The allocation strip under an account's value (UX §2.2): one segment per goal, coloured by
 * goal, the rest Unallocated. Tapping it opens the editor.
 */
export function AllocationStrip({
  recordId,
  allocations,
  value,
}: {
  recordId: string;
  allocations: readonly Allocation[];
  value: Paise;
}) {
  const goals = useGoalNames();
  // Nothing to earmark: no goals yet, or a record worth ₹0 (term cover).
  if (goals.length === 0 || value <= 0) return null;
  const live = allocations.filter((a) => goals.some((g) => g.id === a.goalId));
  const shares = claims(live, value);
  const parts = goals.flatMap((g) => {
    const c = shares.get(g.id) ?? 0;
    return c > 0 ? [{ ...g, pct: Math.floor((c * 100) / value) }] : [];
  });
  const rest = 100 - taggedPercent(live, value);
  const text = [
    ...parts.map((p) => `${p.pct}% ${p.name}`),
    ...(rest > 0 ? [`${rest}% Unallocated`] : []),
  ].join(" · ");
  return (
    <AllocationEditor recordId={recordId} label={`Allocation: ${text}`}>
      <span
        aria-hidden
        className="mt-1 flex h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
      >
        {parts.map((p) => (
          <span
            key={p.id}
            style={{ width: `${p.pct}%`, background: p.colour }}
          />
        ))}
      </span>
      <span className="block text-xs text-neutral-500">{text}</span>
    </AllocationEditor>
  );
}

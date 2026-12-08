"use client";

import { useInlinePanel } from "@/features/dialog/use-inline-panel";
import { primary } from "./reauth";

/** "Remove a way back in": confirms one method's removal; focus in and back (#240). */
export function RemoveMethod({
  label,
  busy,
  onRemove,
  onCancel,
}: {
  label: string;
  busy: boolean;
  onRemove: () => void;
  onCancel: () => void;
}) {
  const panel = useInlinePanel<HTMLDivElement>();
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Remove a way back in"
      className="flex flex-col gap-2 rounded-md border border-neutral-300 p-4 dark:border-neutral-700"
    >
      <p>Remove {label}? It will stop working on every device.</p>
      <button
        type="button"
        disabled={busy}
        onClick={onRemove}
        className={primary}
      >
        Yes, remove
      </button>
      <button type="button" onClick={onCancel} className="underline">
        Cancel
      </button>
    </div>
  );
}

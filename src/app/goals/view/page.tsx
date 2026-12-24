import Link from "next/link";
import { AppGate } from "@/features/auth/app-gate";
import { GoalFromAddress } from "@/features/goals/goal-from-address";

/**
 * Goal detail (#195). The id is in the query, not the path (#365, ADR-0131 §3), so one saved
 * copy of this page opens every goal offline; the goal itself is decrypted on the device.
 */
export default function GoalPage() {
  return (
    <AppGate>
      <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col gap-6 p-4 sm:p-8">
        <Link href="/goals" className="text-sm underline">
          ← Goals
        </Link>
        <GoalFromAddress />
      </main>
    </AppGate>
  );
}

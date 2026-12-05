import Link from "next/link";
import { AppGate } from "@/features/auth/app-gate";
import { GoalDetail } from "@/features/goals/goal-detail";

/** Goal detail (#195). The id is a record id: the goal itself is decrypted on the device. */
export default async function GoalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppGate>
      <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col gap-6 p-4 sm:p-8">
        <Link href="/goals" className="text-sm underline">
          ← Goals
        </Link>
        <GoalDetail id={id} />
      </main>
    </AppGate>
  );
}

import Link from "next/link";
import { BUCKETS } from "@/domain/records/catalogue";
import { Accounts } from "@/features/accounts/accounts";
import { BulkTag } from "@/features/allocations/bulk-tag";
import { AppGate } from "@/features/auth/app-gate";

/**
 * `?bucket=` from Home's composition bar (#194); `?untagged=1` (with an optional `goal`) is
 * the bulk-tagging view from Unallocated and goal detail (#196); anything else lists all.
 */
export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<
    Partial<Record<"bucket" | "untagged" | "goal", string | string[]>>
  >;
}) {
  const { bucket, untagged, goal } = await searchParams;
  const only = BUCKETS.find((b) => b === bucket);
  return (
    <AppGate>
      <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-6 p-4 sm:p-8">
        <Link href="/" className="text-sm underline">
          ← Home
        </Link>
        {untagged ? (
          <>
            <h1 className="text-2xl font-semibold">Tag untagged money</h1>
            <BulkTag goalId={typeof goal === "string" ? goal : undefined} />
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="text-2xl font-semibold">Accounts</h1>
              <Link href="/import" className="text-sm underline">
                Import a spreadsheet
              </Link>
            </div>
            <Accounts bucket={only} />
          </>
        )}
      </main>
    </AppGate>
  );
}

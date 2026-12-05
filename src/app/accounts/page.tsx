import Link from "next/link";
import { BUCKETS } from "@/domain/records/catalogue";
import { Accounts } from "@/features/accounts/accounts";
import { AppGate } from "@/features/auth/app-gate";

/** `?bucket=` from Home's composition bar (#194); anything else lists every account. */
export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ bucket?: string | string[] }>;
}) {
  const { bucket } = await searchParams;
  const only = BUCKETS.find((b) => b === bucket);
  return (
    <AppGate>
      <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-6 p-4 sm:p-8">
        <Link href="/" className="text-sm underline">
          ← Home
        </Link>
        <h1 className="text-2xl font-semibold">Accounts</h1>
        <Accounts bucket={only} />
      </main>
    </AppGate>
  );
}

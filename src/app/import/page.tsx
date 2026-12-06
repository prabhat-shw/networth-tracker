import Link from "next/link";
import { AppGate } from "@/features/auth/app-gate";
import { ImportPage } from "@/features/import/import-page";

/** No search params on purpose: the file and its rows stay in component state (ADR-0092). */
export default function ImportRoute() {
  return (
    <AppGate>
      <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 p-4 sm:p-8">
        <Link href="/accounts" className="text-sm underline">
          ← Accounts
        </Link>
        <h1 className="text-2xl font-semibold">Import a spreadsheet</h1>
        <ImportPage />
      </main>
    </AppGate>
  );
}

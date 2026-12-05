import Link from "next/link";
import { AppGate } from "@/features/auth/app-gate";
import { Insights } from "@/features/insights/insights";

export default function InsightsPage() {
  return (
    <AppGate>
      <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 p-4 sm:p-8">
        <Link href="/" className="text-sm underline">
          ← Home
        </Link>
        <h1 className="text-2xl font-semibold">Insights: this year</h1>
        <Insights />
      </main>
    </AppGate>
  );
}

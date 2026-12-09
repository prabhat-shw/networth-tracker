import Link from "next/link";
import { AppGate } from "@/features/auth/app-gate";
import { SuccessionPage } from "@/features/succession/succession-page";

/** "If something happens to me" (#247, ADR-0097): decrypted and edited on the device only. */
export default function Succession() {
  return (
    <AppGate>
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 p-8 print:hidden">
        <Link href="/settings" className="text-sm underline">
          ← Settings
        </Link>
        <h1 className="text-2xl font-semibold">If something happens to me</h1>
        <SuccessionPage />
      </main>
    </AppGate>
  );
}

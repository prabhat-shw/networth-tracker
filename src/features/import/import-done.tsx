import Link from "next/link";
import type { ImportResult } from "./use-import-writer";

export const plural = (n: number, one: string) =>
  `${n} ${one}${n === 1 ? "" : "s"}`;

/** What an import wrote (ADR-0092), with the way to see it. */
export function ImportDone({ result }: { result: ImportResult }) {
  return (
    <section className="flex flex-col gap-3" aria-live="polite">
      <p className="font-medium">
        Imported: {plural(result.created, "new record")},{" "}
        {plural(result.updated, "update")}
        {result.goals ? `, ${plural(result.goals, "new goal")}` : ""}
        {result.transactions
          ? `, ${plural(result.transactions, "transaction")}`
          : ""}
        .
      </p>
      <p className="text-sm text-neutral-500">
        They sync to the rest of the household like anything you add.
      </p>
      <Link href="/accounts" className="underline">
        See them in Accounts
      </Link>
    </section>
  );
}

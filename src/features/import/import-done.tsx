import Link from "next/link";
import type { ImportResult } from "./use-import-writer";

export const plural = (n: number, one: string) =>
  `${n} ${one}${n === 1 ? "" : "s"}`;

/** What the import screen takes, and its promise: read here, reviewed, never duplicated. */
export function ImportIntro() {
  return (
    <p>
      Bring in a consolidated account statement (CAS PDF from CAMS, KFintech,
      NSDL or CDSL), a broker or bank statement export (.csv), or the interim
      net-worth spreadsheet (the <strong>Holdings</strong> tab, saved as .xlsx).
      The file is read on this device and never uploaded. You review everything
      before it is saved; importing the same file again doesn't duplicate
      anything.
    </p>
  );
}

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

/** The review's one-line count of what confirming writes. */
export function summary(creates: number, total: number, legs: number): string {
  if (!total && !legs) return "Nothing to import yet.";
  const parts = total
    ? [plural(creates, "new record"), plural(total - creates, "update")]
    : [];
  if (legs) parts.push(plural(legs, "new transaction"));
  return `${parts.join(", ").replace(/, ([^,]*)$/, " and $1")}.`;
}

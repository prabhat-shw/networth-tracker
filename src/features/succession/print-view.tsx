import type { SuccessionData } from "@/domain/records/succession";
import type { PrintAccount } from "@/domain/succession/print";

const cell = "border border-neutral-400 px-2 py-1 text-left align-top";

/**
 * The printed succession packet (ADR-0097 §6, #248): plain text for paper, hidden on screen.
 * No balances, folios or net worth; accounts only when the author opted in.
 */
export function PrintView({
  author,
  data,
  printedOn,
  accounts,
}: {
  author: string;
  data: SuccessionData;
  printedOn: string;
  accounts?: readonly PrintAccount[];
}) {
  const section = (title: string, body?: string) =>
    body && (
      <section className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="whitespace-pre-wrap">{body}</p>
      </section>
    );
  return (
    <article
      data-testid="succession-print"
      className="hidden flex-col gap-4 bg-white p-8 text-sm text-black print:flex"
    >
      <h1 className="text-2xl font-semibold">
        If something happens to {author}
      </h1>
      <p>
        Printed {printedOn} · Reviewed {data.reviewedOn}
      </p>
      {section("Where things are", data.whereThings)}
      {section("What to do", data.whatToDo)}
      {data.contacts.length > 0 && (
        <section className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">Whom to call</h2>
          <table className="border-collapse">
            <thead>
              <tr>
                <th className={cell}>Name</th>
                <th className={cell}>Who</th>
                <th className={cell}>Phone</th>
                <th className={cell}>Note</th>
              </tr>
            </thead>
            <tbody>
              {data.contacts.map((c, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: contacts have no id.
                <tr key={i}>
                  <td className={cell}>{c.name}</td>
                  <td className={cell}>{c.role}</td>
                  <td className={cell}>{c.phone}</td>
                  <td className={cell}>{c.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {accounts && accounts.length > 0 && (
        <section className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">My accounts (no balances)</h2>
          <table className="border-collapse">
            <thead>
              <tr>
                <th className={cell}>Name</th>
                <th className={cell}>Kind</th>
                <th className={cell}>Institution</th>
                <th className={cell}>Owners</th>
                <th className={cell}>Nominee</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names can repeat.
                <tr key={i}>
                  <td className={cell}>{a.name}</td>
                  <td className={cell}>{a.kind}</td>
                  <td className={cell}>{a.institution}</td>
                  <td className={cell}>{a.owners.join(", ")}</td>
                  <td className={cell}>
                    {a.nominee === undefined ? "—" : a.nominee ? "Yes" : "No"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <footer className="mt-4 border-t border-neutral-400 pt-2 text-xs">
        Not encrypted. Replaces any earlier print.
      </footer>
    </article>
  );
}

"use client";

import { useState } from "react";
import { istDate } from "@/domain/records/snapshot";
import type { SuccessionData } from "@/domain/records/succession";
import { chipsOf } from "@/domain/succession/packet";
import { useMembers, useSuccession } from "@/features/sync/typed-records";
import { PrintConfirm } from "./print-confirm";
import { SuccessionForm } from "./succession-form";

function Chips({ data, today }: { data: SuccessionData; today: string }) {
  const chips = chipsOf(data, today);
  const list = [
    chips.reviewedMonthsAgo !== undefined &&
      `Reviewed ${chips.reviewedMonthsAgo} months ago`,
    chips.editedSincePrint && "Edited since last print",
  ].filter((c): c is string => !!c);
  if (!list.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {list.map((c) => (
        <li
          key={c}
          className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900 dark:bg-amber-900 dark:text-amber-100"
        >
          {c}
        </li>
      ))}
    </ul>
  );
}

/** Another member's packet: plain text, read-only (ADR-0097 §4). */
function ReadOnly({ data }: { data: SuccessionData }) {
  const block = (title: string, body?: string) =>
    body && (
      <div className="flex flex-col gap-1">
        <h4 className="font-medium">{title}</h4>
        <p className="whitespace-pre-wrap">{body}</p>
      </div>
    );
  return (
    <div className="flex flex-col gap-3 pt-3">
      {block("Where things are", data.whereThings)}
      {block("What to do", data.whatToDo)}
      {data.contacts.length > 0 && (
        <div className="flex flex-col gap-1">
          <h4 className="font-medium">Whom to call</h4>
          <ul className="flex flex-col gap-2">
            {data.contacts.map((c, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: contacts have no id.
              <li key={i}>
                <span className="font-medium">{c.name}</span>
                {c.role && ` · ${c.role}`}
                {c.phone && ` · ${c.phone}`}
                {c.note && (
                  <span className="block text-neutral-500">{c.note}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-neutral-500">Reviewed {data.reviewedOn}</p>
    </div>
  );
}

/**
 * "If something happens to me" (#247, ADR-0097 §2, §4, §5, §7): your packet as a form, and
 * everyone else's read-only, collapsed until tapped so it isn't read over a shoulder.
 */
export function SuccessionPage() {
  const { userId, mine, others } = useSuccession();
  const profiles = useMembers();
  const [saved, setSaved] = useState(false);
  if (!userId) return null;
  const today = istDate(new Date());
  const members = new Set([
    userId,
    ...profiles.keys(),
    ...others.map((e) => e.modifiedBy),
  ]);
  const mineData = mine?.result.value;

  return (
    <div className="flex flex-col gap-6 text-sm print:hidden">
      <div className="flex flex-col gap-2">
        <p>
          Everyone in this household can read this, including anyone you invite
          later.
        </p>
        <p className="font-medium">
          Write where things are kept, never passwords, PINs, OTPs or your
          recovery words.
        </p>
        {members.size === 1 && (
          <p className="text-neutral-500">
            You're the only member so far: until someone joins, only a printed
            copy helps.
          </p>
        )}
      </div>

      <section aria-labelledby="mine-heading" className="flex flex-col gap-3">
        <h2 id="mine-heading" className="text-lg font-semibold">
          Your note
        </h2>
        {mine && mineData ? (
          <>
            <Chips data={mineData} today={today} />
            <PrintConfirm id={mine.id} data={mineData} />
          </>
        ) : (
          <p className="text-neutral-500">You haven't written one.</p>
        )}
        <SuccessionForm
          // Remounts once, when the first save (or sync) brings the record in. Later saves,
          // a print date included, never replace a draft being typed.
          key={mine ? mine.id : "new"}
          memberId={userId}
          saved={saved}
          onSaved={setSaved}
          existing={
            mine && mineData ? { id: mine.id, data: mineData } : undefined
          }
        />
      </section>

      {others.length > 0 && (
        <section
          aria-labelledby="others-heading"
          className="flex flex-col gap-3"
        >
          <h2 id="others-heading" className="text-lg font-semibold">
            From others in your household
          </h2>
          {others.map((e) => {
            const name =
              profiles.get(e.result.value.memberId)?.name ?? "A member";
            return (
              <details
                key={e.id}
                className="rounded-md border border-neutral-200 px-3 py-2 dark:border-neutral-800"
              >
                <summary className="cursor-pointer font-medium focus-visible:outline-2 focus-visible:outline-offset-2">
                  {name}'s note
                </summary>
                <Chips data={e.result.value} today={today} />
                <ReadOnly data={e.result.value} />
              </details>
            );
          })}
        </section>
      )}
    </div>
  );
}

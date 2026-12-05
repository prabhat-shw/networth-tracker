"use client";

import { FULL_BPS } from "@/domain/records/common";
import type { AutoTagRule } from "@/domain/records/goal";
import { bpsToPercent, KIND_OPTIONS, parsePercent } from "@/features/add/kinds";

const field =
  "rounded-md border border-neutral-300 px-2 py-1 dark:border-neutral-700";

/** The rule as typed: kinds picked, codes as one comma-separated line, share in percent. */
export interface RuleInput {
  kinds: string[];
  codes: string;
  share: string;
}

export const ruleInput = (rule?: AutoTagRule): RuleInput => ({
  kinds: rule?.kinds ?? [],
  codes: rule?.instrumentCodes.join(", ") ?? "",
  share: bpsToPercent(rule?.bps ?? FULL_BPS),
});

/**
 * The goal's `autoTag`: `undefined` with no kind and no code (no rule). An unreadable share
 * reads as -1, so the goal schema refuses it and Save stays off.
 */
export function readRule(input: RuleInput): AutoTagRule | undefined {
  const instrumentCodes = [
    ...new Set(input.codes.split(/[\s,]+/).filter(Boolean)),
  ];
  if (input.kinds.length === 0 && instrumentCodes.length === 0)
    return undefined;
  return {
    kinds: input.kinds,
    instrumentCodes,
    bps: parsePercent(input.share) ?? -1,
  };
}

const labelOf = (kind: string) =>
  KIND_OPTIONS.find((o) => o.kind === kind)?.label ?? kind;

/**
 * "Auto-tag rule" on the goal form (#197, ADR-0075): which accounts this goal claims by
 * itself. A rule only pre-fills tags on untagged accounts; it never changes a tagged one.
 */
export function AutoTagFields({
  value,
  onChange,
}: {
  value: RuleInput;
  onChange: (next: RuleInput) => void;
}) {
  const unused = KIND_OPTIONS.filter((o) => !value.kinds.includes(o.kind));
  return (
    <details open={value.kinds.length > 0 || value.codes.trim() !== ""}>
      <summary className="cursor-pointer">Auto-tag rule (optional)</summary>
      <div className="mt-2 flex flex-col gap-2">
        <p className="text-xs text-neutral-500">
          Untagged accounts that match are pre-tagged to this goal. Accounts
          that already have a tag are never changed.
        </p>
        {value.kinds.length > 0 && (
          <ul aria-label="Kinds in the rule" className="flex flex-wrap gap-1">
            {value.kinds.map((k) => (
              <li
                key={k}
                className="flex items-center gap-1 rounded-full border border-neutral-300 px-2 py-0.5 dark:border-neutral-700"
              >
                {labelOf(k)}
                <button
                  type="button"
                  aria-label={`Remove ${labelOf(k)} from the rule`}
                  onClick={() =>
                    onChange({
                      ...value,
                      kinds: value.kinds.filter((x) => x !== k),
                    })
                  }
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        <select
          aria-label="Add a kind to the rule"
          value=""
          onChange={(e) =>
            e.target.value &&
            onChange({ ...value, kinds: [...value.kinds, e.target.value] })
          }
          className={field}
        >
          <option value="">+ All accounts of a kind</option>
          {unused.map((o) => (
            <option key={o.kind} value={o.kind}>
              {o.label}
            </option>
          ))}
        </select>
        <label className="flex flex-col gap-1">
          Instrument codes (optional)
          <input
            value={value.codes}
            onChange={(e) => onChange({ ...value, codes: e.target.value })}
            placeholder="AMFI code or ticker, e.g. 120503, INFY"
            className={field}
          />
        </label>
        <label className="flex items-center gap-2">
          Tag
          <input
            aria-label="Rule share %"
            inputMode="decimal"
            value={value.share}
            onChange={(e) => onChange({ ...value, share: e.target.value })}
            aria-invalid={parsePercent(value.share) === null}
            className={`${field} w-16 text-right`}
          />
          % of each match
        </label>
      </div>
    </details>
  );
}

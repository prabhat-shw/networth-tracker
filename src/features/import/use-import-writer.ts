"use client";

import { useCallback } from "react";
import type { Existing } from "@/domain/import/dedupe";
import type { Household } from "@/domain/import/resolve";
import {
  type Choices,
  type ImportRow,
  review,
  writesOf,
} from "@/domain/import/review";
import { parseRupees } from "@/domain/money";
import { FULL_BPS } from "@/domain/records/common";
import {
  DEFAULT_INFLATION_BPS,
  type GoalData,
  goalData,
} from "@/domain/records/goal";
import { DEFAULT_RETURN_BPS } from "@/features/goals/goal-kinds";
import { useRecordWriter } from "@/features/sync/typed-records";

/** What the review asks for a goal it creates; the rest takes the goal form's defaults. */
export interface NewGoalInput {
  target: string;
  date: string;
}

/** A new goal from its name and the review's two answers, or null while they're invalid. */
export function newGoalData(
  name: string,
  me: string,
  input: NewGoalInput | undefined,
): GoalData | null {
  const parsed = goalData.safeParse({
    kind: "custom",
    name: name.slice(0, 80),
    targetAmount: parseRupees(input?.target ?? "") ?? undefined,
    targetDate: input?.date || undefined,
    inflationBps: DEFAULT_INFLATION_BPS.custom,
    expectedReturnBps: DEFAULT_RETURN_BPS,
    priority: 3,
    owners: [{ memberId: me, shareBps: FULL_BPS }],
  });
  return parsed.success ? parsed.data : null;
}

export interface ImportJob {
  rows: ImportRow[];
  household: Household;
  existing: readonly Existing[];
  choices: Choices;
  goals: Readonly<Record<string, NewGoalInput>>;
}

export interface ImportResult {
  goals: number;
  created: number;
  updated: number;
}

/**
 * Writes a confirmed review: new goals first, then the rows re-reviewed with the new goals'
 * ids, each through `prepareWrite` (updates pass the stored record). A failure part-way
 * leaves what was written; importing the same file again skips it (ADR-0090 dedupe).
 */
export function useImportWriter() {
  const { save } = useRecordWriter();
  return useCallback(
    async (job: ImportJob): Promise<ImportResult> => {
      const { rows, household, existing, choices } = job;
      const goalIds: Record<string, string> = {};
      for (const name of review(rows, household, existing, choices).newGoals) {
        const data = newGoalData(name, household.me, job.goals[name]);
        if (!data) throw new Error("goal details incomplete");
        goalIds[name] = (await save("goal", data)).id;
      }
      const writes = writesOf(
        review(rows, household, existing, choices, goalIds),
      );
      let created = 0;
      let updated = 0;
      for (const w of writes) {
        await save(w.type, w.data as never, w.id);
        if (w.id) updated++;
        else created++;
      }
      return { goals: Object.keys(goalIds).length, created, updated };
    },
    [save],
  );
}

"use client";

import { useSearchParams } from "next/navigation";
import { GoalDetail } from "./goal-detail";

/** The goal named by `?id=` in the address, read on the device (see `goal-href.ts`). */
export function GoalFromAddress() {
  const id = useSearchParams().get("id") ?? "";
  return <GoalDetail key={id} id={id} />;
}

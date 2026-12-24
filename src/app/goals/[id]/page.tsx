import { redirect } from "next/navigation";
import { goalHref } from "@/features/goals/goal-href";

/** The old goal address (#195), kept for links saved before #365. */
export default async function OldGoalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  redirect(goalHref((await params).id));
}

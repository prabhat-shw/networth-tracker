// Commission drag (#29): the Insights card states the total in plain language, lists each
// regular fund against its direct twin, and says honestly when it can't compare yet.
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import type { DragHolding } from "@/domain/insights/commission-drag";
import type { Universe } from "@/domain/prices/universe";
import { assetData } from "@/domain/records/asset";
import { CommissionDrag } from "./commission-drag";

const NAMES = {
  "1": "Parag Parikh Flexi Cap Fund - Regular Plan - Growth",
  "2": "Parag Parikh Flexi Cap Fund - Direct Plan - Growth",
};
const amfi = (date: string, prices: Record<string, string>): Universe => ({
  kind: "amfi",
  date,
  fetchedAt: `${date}T18:00:00.000Z`,
  source: "test",
  currency: "INR",
  prices,
  names: NAMES,
});
const BASE = amfi("2026-01-01", { "1": "100", "2": "100" });
const TODAY = amfi("2026-12-01", { "1": "110", "2": "111.1" });

const fund = (plan: "regular" | "direct", code: string): DragHolding => ({
  id: code,
  data: assetData.parse({
    kind: "mutualFund",
    owners: [
      { memberId: "0a000000-0000-4000-8000-0000000000a1", shareBps: 10_000 },
    ],
    includeInNetWorth: true,
    tags: [],
    asOf: "2026-12-01",
    allocations: [],
    name: "PPFAS Flexi Cap",
    value: 1,
    plan,
    quantity: "100",
    instrument: { source: "amfi", code },
  }),
});

describe("CommissionDrag", () => {
  it("states what regular plans have cost, per fund and in total", async () => {
    const screen = await render(
      <CommissionDrag
        holdings={[fund("regular", "1")]}
        today={TODAY}
        baseline={{ status: "ok", universe: BASE }}
      />,
    );
    await expect
      .element(screen.getByText(/Your regular plans have cost/))
      .toBeVisible();
    await expect
      .element(screen.getByText(/since 1 Jan 2026/).first())
      .toBeVisible();
    expect(screen.getByText("₹110").elements()).toHaveLength(2);
    await expect
      .element(screen.getByText(/vs Parag Parikh .* Direct Plan/))
      .toBeVisible();
  });

  it("says there is nothing to compare without a regular fund", async () => {
    const screen = await render(
      <CommissionDrag
        holdings={[fund("direct", "2")]}
        today={TODAY}
        baseline={{ status: "ok", universe: BASE }}
      />,
    );
    await expect.element(screen.getByText(/Nothing to compare/)).toBeVisible();
  });

  it("asks to come back while the NAV history is under a month", async () => {
    const screen = await render(
      <CommissionDrag
        holdings={[fund("regular", "1")]}
        today={TODAY}
        baseline={{ status: "ok", universe: amfi("2026-11-20", BASE.prices) }}
      />,
    );
    await expect
      .element(screen.getByText(/Come back from 20 Dec 2026/))
      .toBeVisible();
  });

  it("says so when the NAVs couldn't load", async () => {
    const screen = await render(
      <CommissionDrag
        holdings={[fund("regular", "1")]}
        today={undefined}
        baseline={{ status: "unavailable" }}
      />,
    );
    await expect
      .element(screen.getByText(/Couldn't load mutual fund NAVs/))
      .toBeVisible();
  });
});

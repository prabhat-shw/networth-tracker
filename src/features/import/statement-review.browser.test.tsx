// Statement rows in the review and the writer (#279, ADR-0106): legs and lots shown per row,
// the investor asked about once, new legs written on their records, a re-import adds nothing.
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { existingOf } from "@/domain/import/dedupe";
import {
  householdOf,
  type ImportRow,
  NO_CHOICES,
  review,
} from "@/domain/import/review";
import { balaProfile, fakeSync, mount } from "@/features/add/test-sync";
import { useHouseholdSync } from "@/features/sync/sync-provider";
import { useTypedRecords } from "@/features/sync/typed-records";
import { cams, folio, universes } from "@/parsers/cas/cas-fixture";
import { camsRows } from "@/parsers/cas/drafts";
import { Questions } from "./questions";
import { ReviewRows } from "./review";
import { useImportWriter } from "./use-import-writer";

/** The import page's review and confirm, fed parsed statement rows (the PDF step is #262). */
function Harness({ rows }: { rows: ImportRow[] }) {
  const sync = useHouseholdSync();
  const typed = useTypedRecords();
  const write = useImportWriter();
  const household = householdOf(typed, sync?.userId ?? "");
  const existing = existingOf(typed);
  const [choices, setChoices] = useState(NO_CHOICES);
  const [done, setDone] = useState("");
  const plan = review(rows, household, existing, choices);
  return (
    <>
      <Questions
        owners={plan.owners}
        goals={plan.goals}
        household={household}
        choices={choices}
        onChoices={setChoices}
        goalInputs={{}}
        onGoalInput={() => {}}
      />
      <ReviewRows
        review={plan}
        existing={existing}
        choices={choices}
        onChoices={setChoices}
      />
      <button
        type="button"
        onClick={async () => {
          const r = await write({
            rows,
            household,
            existing,
            choices,
            goals: {},
          });
          setDone(`done ${r.created}/${r.updated}/${r.transactions}`);
        }}
      >
        Write
      </button>
      <output>{done}</output>
    </>
  );
}

const statement = () =>
  camsRows(
    cams([folio(), folio({ folio: "999", closingUnits: "16" })]),
    universes,
  );

describe("statement rows", () => {
  it("shows legs and lots, asks once, writes legs on their records, then adds nothing", async () => {
    const { sync, saved } = fakeSync([balaProfile]);
    const screen = await mount(sync, <Harness rows={statement()} />);

    await expect
      .element(screen.getByLabelText(/Who is “Test Investor”/))
      .toBeVisible();
    expect(screen.getByLabelText(/Who is/).elements()).toHaveLength(1);
    await expect
      .element(screen.getByText("3 new transactions").first())
      .toBeVisible();
    await expect
      .element(screen.getByText(/Tax lots from the statement: 2/))
      .toBeVisible();
    await expect.element(screen.getByText(/No tax lots:/)).toBeVisible();

    await screen.getByLabelText(/Who is “Test Investor”/).selectOptions("Bala");
    await screen.getByRole("button", { name: "Write" }).click();
    await expect.element(screen.getByText("done 2/0/6")).toBeVisible();

    const assets = saved().filter((r) => r.type === "asset");
    const legs = saved().filter((r) => r.type === "transaction");
    expect(assets).toHaveLength(2);
    expect(legs).toHaveLength(6);
    for (const a of assets)
      expect(
        legs.filter(
          (l) => (l.data as { accountId: string }).accountId === a.id,
        ),
      ).toHaveLength(3);
    expect((assets[0].data as { lots?: unknown[] }).lots).toHaveLength(2);
    expect((assets[1].data as { lots?: unknown[] }).lots).toBeUndefined();

    // The first mount stays on the page: the second one's controls come last.
    const again = await mount(sync, <Harness rows={statement()} />);
    await again
      .getByLabelText(/Who is “Test Investor”/)
      .last()
      .selectOptions("Bala");
    await expect
      .element(again.getByText("Already up to date").first())
      .toBeVisible();
    expect(again.getByText(/new transaction/).elements()).toHaveLength(0);
    await again.getByRole("button", { name: "Write" }).last().click();
    await expect.element(again.getByText("done 0/0/0")).toBeVisible();
    expect(saved()).toHaveLength(8);
  });

  it("offers the importer when no member has saved a name (#288)", async () => {
    const { sync, saved } = fakeSync([]);
    const screen = await mount(sync, <Harness rows={statement()} />);

    await screen.getByLabelText(/Who is “Test Investor”/).selectOptions("Me");
    await screen.getByRole("button", { name: "Write" }).click();
    await expect.element(screen.getByText("done 2/0/6")).toBeVisible();
    const assets = saved().filter((r) => r.type === "asset");
    expect(assets.map((a) => (a.data as { owners: unknown }).owners)).toEqual([
      [{ memberId: sync.userId, shareBps: 10_000 }],
      [{ memberId: sync.userId, shareBps: 10_000 }],
    ]);
  });

  it("lists unnamed members with a numbered fallback", async () => {
    const { sync } = fakeSync([]);
    const [a, b] = [
      "0a000000-0000-4000-8000-00000000000a",
      "0a000000-0000-4000-8000-00000000000b",
    ];
    const screen = await mount(
      sync,
      <Questions
        owners={[{ name: "X", match: { status: "unknown" } }]}
        goals={[]}
        household={{
          me: sync.userId,
          members: [
            { memberId: sync.userId },
            { memberId: a },
            { memberId: b },
          ],
          goals: [],
        }}
        choices={NO_CHOICES}
        onChoices={() => {}}
        goalInputs={{}}
        onGoalInput={() => {}}
      />,
    );
    const options = screen.getByRole("option").elements();
    expect(options.map((o) => o.textContent)).toEqual([
      "Choose a member…",
      "Me",
      "A member (1)",
      "A member (2)",
    ]);
  });
});

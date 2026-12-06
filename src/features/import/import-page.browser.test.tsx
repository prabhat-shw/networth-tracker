// Import screen (#223): read on-device, review, nothing written until confirmed, no dupes.
import { describe, expect, it } from "vitest";
import {
  ASHA,
  BALA,
  balaProfile,
  fakeSync,
  mount,
} from "@/features/add/test-sync";
import { makeZip } from "@/parsers/zip-fixture";
import { ImportPage } from "./import-page";

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const R =
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEADER = ["Name", "Type", "Current value ₹", "As of", "Owners", "Goal"];

const cell = (v: string) =>
  v === "" ? "<c/>" : `<c t="inlineStr"><is><t>${v}</t></is></c>`;

/** A synthetic interim template with just the Holdings tab (no household data). */
async function workbook(rows: string[][]): Promise<File> {
  const grid = [HEADER, ...rows];
  const sheet = `<worksheet ${NS}><sheetData>${grid
    .map((r) => `<row>${r.map(cell).join("")}</row>`)
    .join("")}</sheetData></worksheet>`;
  const zip = await makeZip([
    {
      name: "xl/workbook.xml",
      data: `<workbook ${NS} ${R}><sheets><sheet name="Holdings" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="…/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    },
    { name: "xl/worksheets/sheet1.xml", data: sheet },
  ]);
  return new File([new Uint8Array(zip)], "net-worth.xlsx");
}

const ROWS = [
  ["EXAMPLE — HDFC savings", "Bank account", "1000", "", "", ""],
  ["SBI savings", "Bank account", "125000", "2026-12-01", "", ""],
  [
    "Joint account",
    "Bank account",
    "50000",
    "2026-12-01",
    "Me 50; Ravi 50",
    "",
  ],
  ["Rainy day", "Bank account", "300000", "2026-12-01", "", "Emergency"],
  ["Yacht", "Boat", "100", "", "", ""],
];

describe("ImportPage", () => {
  it("reviews the file, writes only on confirm, and a second import adds nothing", async () => {
    const { sync, saved } = fakeSync([balaProfile]);
    const screen = await mount(sync, <ImportPage />);
    await screen
      .getByLabelText("Choose the spreadsheet")
      .upload(await workbook(ROWS));

    // Review: reasons, defaults, the unknown owner and the new goal — and nothing saved.
    await expect.element(screen.getByText(/Unknown type "Boat"/)).toBeVisible();
    await expect
      .element(screen.getByText(/1 example row is left out/))
      .toBeVisible();
    await expect
      .element(screen.getByText(/Account type: Savings/).first())
      .toBeVisible();
    await expect.element(screen.getByText(/Who is "Ravi"\?/)).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Import 2 rows" }))
      .toBeDisabled();
    expect(saved()).toEqual([]);

    await screen.getByLabelText(/Who is “Ravi”/).selectOptions("Bala");
    await screen.getByLabelText(/Target amount/).fill("600000");
    await screen.getByLabelText("Target date").fill("2028-01-01");
    expect(saved()).toEqual([]);

    await screen.getByRole("button", { name: "Import 3 rows" }).click();
    await expect
      .element(
        screen.getByText(/Imported: 3 new records, 0 updates, 1 new goal/),
      )
      .toBeVisible();
    const all = saved();
    const goal = all.find((r) => r.type === "goal");
    expect(goal?.data).toMatchObject({
      name: "Emergency",
      targetAmount: 6_00_000_00,
    });
    const assets = all.filter((r) => r.type === "asset");
    expect(assets.map((a) => (a.data as { name: string }).name)).toEqual([
      "SBI savings",
      "Joint account",
      "Rainy day",
    ]);
    const joint = assets[1].data as { owners: unknown; value: number };
    expect(joint.value).toBe(50_000_00);
    expect(joint.owners).toEqual([
      { memberId: ASHA, shareBps: 5_000 },
      { memberId: BALA, shareBps: 5_000 },
    ]);
    expect((assets[2].data as { allocations: unknown }).allocations).toEqual([
      { goalId: goal?.id, mode: "percent", bps: 10_000 },
    ]);

    // The same file again: the goal now matches, every row is already up to date.
    const again = await mount(sync, <ImportPage />);
    await again
      .getByLabelText("Choose the spreadsheet")
      .upload(await workbook(ROWS));
    await expect
      .element(again.getByText("Already up to date").first())
      .toBeVisible();
    await expect
      .element(again.getByText(/Nothing to import yet/))
      .toBeVisible();
    expect(saved()).toHaveLength(all.length);
  });

  it("refuses a file that isn't .xlsx before reading it", async () => {
    const { sync, saved } = fakeSync();
    const screen = await mount(sync, <ImportPage />);
    await screen
      .getByLabelText("Choose the spreadsheet")
      .upload(new File(["a,b"], "net-worth.csv"));
    await expect.element(screen.getByText(/Pick an \.xlsx file/)).toBeVisible();
    expect(saved()).toEqual([]);
  });
});

// Spreadsheet import (#223, ADR-0092). A picks a synthetic interim template on /import; the
// file is parsed in a worker on the device and nothing is written until the review is
// confirmed. B sees the imported records after sync. Neither the file nor any name from it
// reaches a request, browser storage or a server table.
import { expect, test } from "@playwright/test";
import { makeZip } from "@/parsers/zip-fixture";
import { pairHousehold } from "./household";
import { database, expectNoLeaks, newEmail, profiles } from "./support";

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const R =
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

async function template(rows: string[][]): Promise<Buffer> {
  const grid = [["Name", "Type", "Current value ₹", "Goal", "Notes"], ...rows];
  const cell = (v: string) =>
    v ? `<c t="inlineStr"><is><t>${v}</t></is></c>` : "<c/>";
  const zip = await makeZip([
    {
      name: "xl/workbook.xml",
      data: `<workbook ${NS} ${R}><sheets><sheet name="Holdings" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="…/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: `<worksheet ${NS}><sheetData>${grid
        .map((r) => `<row>${r.map(cell).join("")}</row>`)
        .join("")}</sheetData></worksheet>`,
      deflate: true,
    },
  ]);
  return Buffer.from(zip);
}

test("import: review before writing, B sees the records, nothing leaks", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const run = profiles(browser);
  const sql = database();
  const tag = Date.now();
  const text = {
    savings: `Imported savings ${tag}`,
    fd: `Imported deposit ${tag}`,
    goal: `Imported goal ${tag}`,
    note: `From the sheet ${tag}`,
  };
  try {
    const { a, b, words } = await pairHousehold(
      run,
      newEmail("impa"),
      newEmail("impb"),
    );
    await a.goto("/accounts");
    await a.getByRole("link", { name: "Import a spreadsheet" }).click();
    await a.getByLabel("Choose the spreadsheet").setInputFiles({
      name: "net-worth.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: await template([
        ["EXAMPLE — sample", "Bank account", "1", "", ""],
        [text.savings, "Bank account", "125000", "", text.note],
        [text.fd, "Bank account", "300000", text.goal, ""],
        [`Broken ${tag}`, "Boat", "1", "", ""],
      ]),
    });
    await expect(a.getByText(/Unknown type "Boat"/)).toBeVisible({
      timeout: 30_000,
    });
    await a.getByLabel(/Target amount/).fill("600000");
    await a.getByLabel("Target date").fill("2030-01-01");
    // Nothing is written before the confirm.
    expect(
      await a.evaluate(() => document.body.innerText.includes("Imported:")),
    ).toBe(false);
    await a.getByRole("button", { name: "Import 2 rows" }).click();
    await expect(
      a.getByText(/Imported: 2 new records, 0 updates, 1 new goal/),
    ).toBeVisible({ timeout: 30_000 });

    await b.goto("/accounts");
    await expect(b.getByText(text.savings)).toBeVisible({ timeout: 60_000 });
    await expect(b.getByText(text.fd)).toBeVisible();
    await b.goto("/goals");
    await expect(b.getByText(text.goal).first()).toBeVisible({
      timeout: 30_000,
    });

    await expectNoLeaks(run, sql, [
      ...Object.values(text),
      "net-worth.xlsx",
      words.join(" "),
    ]);
  } finally {
    await run.close();
    await sql.end();
  }
});

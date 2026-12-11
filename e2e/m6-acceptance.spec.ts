// M6 acceptance (#269; docs/phases/M6.md item 15). A imports a synthetic password-protected
// CAMS CAS (PDF, AES-256) and a bank CSV on /import. The files are parsed on the device: no
// request leaves A's browser between picking a file and its review. B sees the fund, its
// tax lots and the legs of both statements after sync. The same files again add nothing, and
// no name, folio, password or narration reaches a request, browser storage or a table.
// Synthetic only: every name, folio, PAN and ISIN below is invented (ADR-0098 §11).
import { expect, type Page, type Request, test } from "@playwright/test";
import { ISIN_A } from "@/parsers/cas/cas-fixture";
import { buildPdf, type FixtureText } from "@/parsers/pdf/pdf-fixture";
import { pairHousehold } from "./household";
import { database, expectNoLeaks, newEmail, profiles } from "./support";

/** `|` splits a line into cells; lines run down the page from the top. */
function pdfPage(...rows: string[]): FixtureText[] {
  return rows.flatMap((row, i) =>
    row.split("|").map((text, k) => ({
      x: 40 + k * 90,
      y: 760 - i * 14,
      text: text.trim(),
    })),
  );
}

/** Letters only, so a tag never reads as a figure in a statement line. */
const letters = (n: number) =>
  n.toString(36).replace(/\d/g, (d) => "qwertyuiop"[Number(d)]);

/** Every request `page` sends while `during` runs, once the page's own start-up has gone quiet. */
async function requestsDuring(page: Page, during: () => Promise<void>) {
  await page.waitForLoadState("networkidle");
  const seen: Request[] = [];
  const log = (r: Request) => seen.push(r);
  page.context().on("request", log);
  try {
    await during();
  } finally {
    page.context().off("request", log);
  }
  return seen;
}

test("M6: a protected CAS and a bank CSV import once, B sees records, lots and legs, nothing leaks", async ({
  browser,
}) => {
  test.setTimeout(360_000);
  const run = profiles(browser);
  const sql = database();
  const tag = Date.now();
  const word = letters(tag).toUpperCase();
  const text = {
    investor: `ASHA ${word}`,
    member: `Asha${word.toLowerCase()}`,
    scheme: `Sample${word} Flexi Cap Fund`,
    folio: `${tag}`,
    pan: "ZZZZZ9999Z",
    email: `investor.${word.toLowerCase()}@example.invalid`,
    password: `PW${word}9Z`,
    savings: `Savings ${tag}`,
    salary: `Salary ${word}`,
    coffee: `UPI coffee ${word}`,
    casFile: `cas-${tag}.pdf`,
    bankFile: `bank-${tag}.csv`,
  };
  const scheme = `${text.scheme} - Direct Plan - Growth`;
  // Hand FIFO: buy 10 @ ₹100, buy 10 @ ₹120, redeem 5 → lots 5 (₹500) + 10 (₹1,200),
  // three legs, 15 units at ₹130 = ₹1,950.
  const cas = pdfPage(
    "Consolidated Account Statement",
    "01-Jan-2025 To 30-Nov-2026",
    `Email Id: ${text.email}`,
    text.investor,
    "1 Sample Street, Testville 000000",
    "Example Mutual Fund",
    `Folio No: ${text.folio} | PAN: ${text.pan} | KYC: OK PAN: OK`,
    text.investor,
    `X1-${scheme} - ISIN: ${ISIN_A} Registrar : CAMS`,
    "Opening Unit Balance: 0.000",
    "10-Jan-2025 | Purchase | 1,000.00 | 10.000 | 100.0000 | 10.000",
    "10-Jun-2025 | Purchase | 1,200.00 | 10.000 | 120.0000 | 20.000",
    "10-Feb-2026 | Redemption | (650.00) | (5.000) | 130.0000 | 15.000",
    "Closing Unit Balance: 15.000 | NAV on 28-Nov-2026: INR 130.0000 | Total Cost Value: 1,700.00 | Market Value on 28-Nov-2026: INR 1,950.00",
  );
  const casFile = {
    name: text.casFile,
    mimeType: "application/pdf",
    buffer: Buffer.from(await buildPdf([cas], { password: text.password })),
  };
  const bankFile = {
    name: text.bankFile,
    mimeType: "text/csv",
    buffer: Buffer.from(
      [
        "Date,Narration,Debit,Credit,Balance",
        "01/04/2026,Opening balance,,,1000.00",
        `02/04/2026,${text.coffee},120.00,,880.00`,
        `02/04/2026,${text.coffee},120.00,,760.00`,
        `03/04/2026,${text.salary},,50000.00,50760.00`,
      ].join("\r\n"),
    ),
  };

  try {
    const emailA = newEmail("m6a");
    const { a, b, words } = await pairHousehold(run, emailA, newEmail("m6b"));
    const [{ householdId }] = await sql<{ householdId: string }[]>`
      select m.household_id as "householdId" from household_members m
      join "user" u on u.id = m.member_id where u.email = ${emailA}`;
    const count = async () =>
      (
        await sql`select id from records
          where household_id = ${householdId} and not deleted`
      ).length;

    // A names themself: the CAS investor name is answered by picking a named member.
    await a.goto("/");
    await a
      .getByLabel("What should your household call you?")
      .fill(text.member);
    await a.getByRole("button", { name: "Save", exact: true }).click();
    await expect(a.getByText("You appear as")).toBeVisible({ timeout: 30_000 });

    // The bank account the statement goes onto (a bank import never creates one).
    await a.goto("/accounts");
    await a
      .getByRole("button", { name: /^(Add|Add your first account)$/ })
      .click();
    const form = a.getByRole("dialog");
    await form.getByRole("button", { name: "Cash & Bank" }).click();
    await form
      .getByRole("button", { name: "Bank account", exact: true })
      .click();
    await form.getByLabel("Name").fill(text.savings);
    await form.getByLabel("Current value ₹").fill("1,000");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form).toBeHidden();
    // Settle before counting: the name, the account and today's snapshot (written on the first
    // sync after a reload once there is an asset), so no late write lands inside an import.
    await expect(async () => {
      await a.reload();
      expect(await count()).toBe(3);
    }).toPass({ timeout: 60_000 });
    const base = await count();

    // CAS: the password is asked for, and the file is opened and read with no request.
    await a.goto("/import");
    const choose = a.getByLabel("Choose a file");
    const field = a.getByLabel("PDF password");
    const parseRequests = await requestsDuring(a, async () => {
      await choose.setInputFiles(casFile);
      await expect(field).toBeFocused({ timeout: 30_000 });
      await field.fill(text.password);
      await a.getByRole("button", { name: "Open" }).click();
      await expect(a.getByText(scheme).first()).toBeVisible({
        timeout: 30_000,
      });
    });
    await a
      .getByLabel(`Who is “${text.investor}”?`)
      .selectOption({ label: text.member });
    await expect(a.getByText("3 new transactions").first()).toBeVisible();
    await expect(a.getByText(/Tax lots from the statement: 2/)).toBeVisible();
    await a.getByRole("button", { name: "Import 1 row" }).click();
    await expect(
      a.getByText("Imported: 1 new record, 0 updates, 3 transactions."),
    ).toBeVisible({ timeout: 30_000 });
    await expect.poll(count, { timeout: 30_000 }).toBe(base + 4);

    // Bank CSV: columns asked once, then the legs go onto the one bank account.
    await a.goto("/import");
    parseRequests.push(
      ...(await requestsDuring(a, async () => {
        await choose.setInputFiles(bankFile);
        await expect(a.getByLabel("Date format")).toBeVisible({
          timeout: 30_000,
        });
      })),
    );
    await a.getByLabel("Date format").selectOption("DD/MM/YYYY");
    await a.getByRole("button", { name: "Use these columns" }).click();
    await expect(a.getByText("3 new transactions.")).toBeVisible();
    await a.getByRole("button", { name: "Add 3 transactions" }).click();
    await expect(
      a.getByText(/^Imported: 0 new records, \d updates?, 3 transactions\.$/),
    ).toBeVisible({ timeout: 30_000 });
    await expect.poll(count, { timeout: 30_000 }).toBe(base + 7);

    // Parsing sent nothing: background reads (sync pulls, prices, the worker's script) may
    // run, but no request carries a body, and no URL holds the file's name or any of its text.
    const secrets = Object.values(text);
    expect(
      parseRequests
        .filter(
          (r) =>
            r.method() !== "GET" ||
            r.postDataBuffer() !== null ||
            secrets.some((s) => decodeURIComponent(r.url()).includes(s)),
        )
        .map((r) => `${r.method()} ${r.url()}`),
      "requests while parsing",
    ).toEqual([]);

    // Re-import: both files again add nothing.
    await a.goto("/import");
    await choose.setInputFiles(casFile);
    await field.fill(text.password);
    await a.getByRole("button", { name: "Open" }).click();
    await a
      .getByLabel(`Who is “${text.investor}”?`)
      .selectOption({ label: text.member });
    await expect(a.getByText("Already up to date").first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(a.getByText("Nothing to import yet.")).toBeVisible();
    await expect(
      a.getByRole("button", { name: /^(Import|Add) / }),
    ).toBeDisabled();

    await a.goto("/import");
    await choose.setInputFiles(bankFile);
    await expect(
      a.getByRole("button", { name: "Nothing new to add" }),
    ).toBeDisabled({ timeout: 30_000 });
    expect(await count()).toBe(base + 7);

    // B, after sync: the fund with its value, its lots and its legs; the bank account's legs.
    await expect(async () => {
      await b.goto("/accounts");
      await expect(b.getByText(scheme).first()).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    const legsOf = async (account: string, n: number) => {
      await b
        .getByRole("button", { name: `Transactions for ${account}` })
        .click();
      const sheet = b.getByRole("dialog");
      await expect(sheet.getByRole("button", { name: /^Edit / })).toHaveCount(
        n,
        { timeout: 30_000 },
      );
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(sheet).toBeHidden();
    };
    await legsOf(scheme, 3);
    await legsOf(text.savings, 3);
    await b
      .getByRole("button", { name: `Transactions for ${text.savings}` })
      .click();
    await expect(
      b
        .getByRole("dialog")
        .getByRole("button", { name: `Edit ${text.salary} on 2026-04-03` }),
    ).toBeVisible();
    await b.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    await b.getByRole("button", { name: scheme, exact: true }).click();
    const record = b.getByRole("dialog");
    await expect(record.getByLabel("Lot 1 units")).toHaveValue("5");
    await expect(record.getByLabel("Lot 1 cost ₹")).toHaveValue(/^500(\.00)?$/);
    await expect(record.getByLabel("Lot 1 bought on")).toHaveValue(
      "2025-01-10",
    );
    await expect(record.getByLabel("Lot 2 units")).toHaveValue("10");
    await expect(record.getByLabel("Lot 2 bought on")).toHaveValue(
      "2025-06-10",
    );

    await expectNoLeaks(run, sql, [
      ...Object.values(text),
      "Sample Street",
      '"type":"transaction"',
      '"kind":"mutualFund"',
      words.join(" "),
    ]);
  } finally {
    await run.close();
    await sql.end();
  }
});

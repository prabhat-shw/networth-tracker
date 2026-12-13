// M7 acceptance (#326; docs/phases/M7.md item 8). Playwright's clock walks one household
// through two check-ins a year apart (15 Apr 2025, 15 Apr 2026). On the first, A types a PPF
// with two deposits, an RSU grant, a chit before its prize and a vehicle on the default curve;
// on the second, nobody types anything and every figure has moved: the PPF earned its interest
// on 31 March, two more RSU tranches vested, the chit won its prize (₹0, instalments owed) and
// the vehicle lost a year. Both days' snapshots hold the estimates. B sees the same figures,
// no request is made for an estimate, and no name or field reaches a request or a table.
import { expect, type Page, test } from "@playwright/test";
import { E2E_ORIGIN } from "./env";
import { pairHousehold } from "./household";
import { fixture, HELD, ingestFixtures, istDaysAgo } from "./prices";
import {
  appHeading,
  database,
  expectNoLeaks,
  newEmail,
  profiles,
  protectWithKit,
} from "./support";

/** 10:00 IST on each check-in day. */
const DAY = {
  first: "2025-04-15T10:00:00+05:30",
  second: "2026-04-15T10:00:00+05:30",
};

const hero = (page: Page) => page.getByRole("region", { name: "Net worth" });

async function setClock(pages: Page[], iso: string) {
  for (const p of pages) await p.context().clock.setSystemTime(new Date(iso));
}

async function reopen(page: Page, path = "/") {
  await page.goto(path);
  const ready =
    path === "/" ? appHeading(page) : page.getByRole("heading", { level: 1 });
  await expect(ready).toBeVisible({ timeout: 30_000 });
}

/** Opens the add form on `kind` and fills the shared fields. */
async function startAdd(
  page: Page,
  bucket: string,
  kind: string,
  name: string,
  value: string,
) {
  await page
    .getByRole("button", { name: /^(Add|Add your first account)$/ })
    .click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: bucket }).click();
  await form.getByRole("button", { name: kind, exact: true }).click();
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Current value ₹").fill(value);
  return form;
}

async function save(form: ReturnType<Page["getByRole"]>) {
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toBeHidden();
}

/** "Money in" from an account's transaction sheet, dated in the past. */
async function moneyIn(
  page: Page,
  account: string,
  amount: string,
  date: string,
) {
  await page
    .getByRole("button", { name: `Transactions for ${account}` })
    .click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Add transaction" }).click();
  await sheet.getByLabel("Amount ₹").fill(amount);
  await sheet.getByLabel("Date").fill(date);
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    sheet.getByRole("button", { name: /^Edit / }).first(),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
}

/** The Accounts row whose name button is `name`. */
const row = (page: Page, name: string) =>
  page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name, exact: true }) });

test("M7: a PPF accrues, an RSU vests, a chit wins, a vehicle depreciates; B agrees, no leaks", async ({
  browser,
}) => {
  test.setTimeout(480_000);
  const run = profiles(browser);
  const sql = database();
  const tag = Date.now();
  const email = { a: newEmail("m7a"), b: newEmail("m7b") };
  const text = {
    ppf: `PPF ${tag}`,
    rsu: `Grant ${tag}`,
    chit: `Chit ${tag}`,
    car: `Car ${tag}`,
  };
  // Every request A and B send from the second check-in on: none may leave the origin, and
  // price requests stay fixed public URLs (ADR-0005), so no estimate is fetched.
  const later: string[] = [];

  try {
    // Public US prices and USD for the RSU, never a real feed (fixtures, ADR-0066). Dated ten
    // days back so M4's own "latest" file stays the latest.
    const priced = istDaysAgo(10);
    await ingestFixtures([fixture("us", priced), fixture("fx", priced)]);

    const { a, b, words } = await pairHousehold(run, email.a, email.b);
    // B needs a recovery method before the server takes B's pushes (ADR-0040), then waits
    // offline, so it never writes a snapshot dated by the real clock.
    await b.goto("/settings");
    await b.getByRole("button", { name: "Add a way back in" }).click();
    const wordsB = await protectWithKit(b, "Add a way back in");
    await b.goto("about:blank");

    const [{ householdId }] = await sql<{ householdId: string }[]>`
      select m.household_id as "householdId" from household_members m
      join "user" u on u.id = m.member_id where u.email = ${email.a}`;
    const count = async () =>
      (
        await sql`select id from records
          where household_id = ${householdId} and not deleted`
      ).length;
    const base = await count();
    /** Reloads A until the server holds `n` more live records than at the start. */
    const settle = (n: number) =>
      expect(async () => {
        await reopen(a);
        expect(await count()).toBe(base + n);
      }).toPass({ timeout: 60_000 });

    // Check-in 1 (15 Apr 2025).
    await setClock([a, b], DAY.first);
    await reopen(a);
    // The snapshot writer runs after every successful sync once an asset exists (ADR-0070),
    // so A types the whole first check-in offline: the writes queue on the device and today's
    // snapshot is written on the first sync back online, with every record and deposit in it.
    await a.context().setOffline(true);

    // PPF: ₹1,00,000 on 1 Apr, then ₹12,000 on 3 Apr (by the 5th: earns from April) and
    // ₹6,000 on 10 Apr (after the 5th: earns from May).
    let form = await startAdd(
      a,
      "Retirement & Small Savings",
      "PPF",
      text.ppf,
      "1,00,000",
    );
    await form.getByLabel("As of", { exact: true }).fill("2025-04-01");
    await save(form);

    // RSU: 400 units over 48 months, quarterly from 15 Apr 2024, a 12-month cliff. Today is
    // the cliff: four tranches of 25 vest together.
    form = await startAdd(a, "Investments", "RSU / ESPP", text.rsu, "1");
    await form.getByLabel("Vested units", { exact: true }).fill("100");
    await form.getByLabel("Ticker", { exact: true }).fill(HELD.us.code);
    await form.getByLabel("Vesting start").fill("2024-04-15");
    await form.getByLabel("Vesting schedule").selectOption("quarterly");
    await form.getByLabel("Unvested units (not in net worth)").fill("300");
    await form.getByLabel("Total units granted").fill("400");
    await form.getByLabel("Vests over (months)").fill("48");
    await form.getByLabel("Cliff (months)").fill("12");
    await save(form);

    // Chit: ₹5,000 a month for 20 months, 4 paid (₹20,000), the prize taken in month 10.
    form = await startAdd(
      a,
      "Lending & Loans",
      "Chit fund",
      text.chit,
      "20,000",
    );
    await form.getByLabel("Monthly instalment ₹").fill("5,000");
    await form.getByLabel("Months paid").fill("4");
    await form.getByLabel("Total months").fill("20");
    await form.getByLabel("Prize taken in month").fill("10");
    await form.getByLabel("Prize amount ₹").fill("80,000");
    await save(form);

    // Vehicle: ₹10,00,000 on the curve the form pre-fills (15% declining, ADR-0113 §9).
    form = await startAdd(
      a,
      "Property & Valuables",
      "Vehicle",
      text.car,
      "10,00,000",
    );
    await expect(form.getByLabel("Depreciation", { exact: true })).toHaveValue(
      "declining",
    );
    await expect(form.getByLabel("Depreciation % a year")).toHaveValue("15");
    await save(form);

    // In-app navigation: offline, a page load would fail.
    await a.getByRole("link", { name: "Accounts", exact: true }).click();
    await expect(
      a.getByRole("heading", { level: 1, name: "Accounts", exact: true }),
    ).toBeVisible();
    await moneyIn(a, text.ppf, "12,000", "2025-04-03");
    await moneyIn(a, text.ppf, "6,000", "2025-04-10");
    expect(await count()).toBe(base); // nothing has left the device yet
    // Back online: four records, two transactions and the 15 Apr 2025 snapshot.
    await a.context().setOffline(false);
    await settle(7);

    // Hand-computed, 15 Apr 2025 (no month of PPF interest is complete yet):
    //   PPF 1,00,000 + 12,000 + 6,000                       = 1,18,000
    //   RSU 100 × $231.81 × ₹84.2                           = 19,51,840.20
    //   chit 4 × 5,000 (no anniversary yet)                 = 20,000
    //   car (its own day)                                   = 10,00,000
    //   total                                               = 30,89,840.20 → ₹30,89,840
    await expect(
      hero(a).getByText("₹30,89,840", { exact: true }),
    ).toBeVisible();
    await a.goto("/accounts");
    await expect(row(a, text.ppf)).toContainText("₹1,18,000");
    await expect(row(a, text.rsu)).toContainText("₹19,51,840");
    await expect(row(a, text.rsu)).toContainText("300 unvested · not counted");
    await expect(row(a, text.chit)).toContainText("₹20,000");
    await expect(row(a, text.car)).toContainText("₹10,00,000");

    // Check-in 2 (15 Apr 2026): nothing typed; the reload writes today's snapshot.
    for (const p of [a, b])
      p.context().on("request", (r) => {
        const url = new URL(r.url());
        if (!url.protocol.startsWith("http")) return; // data: and blob: stay in the page
        later.push(`${r.method()} ${url.origin}${url.pathname}${url.search}`);
      });
    await setClock([a, b], DAY.second);
    await settle(8);

    // Hand-computed, 15 Apr 2026:
    //   PPF at 7.1% (ADR-0114), on each month's lowest balance from the 5th:
    //     April 1,12,000 × 7.1% ÷ 12                        =   662.67
    //     May–March 11 × 1,18,000 × 7.1% ÷ 12               = 7,679.83
    //     credited 31 Mar 2026, to the rupee: 8,342.50       → 8,343 (half-up)
    //     1,18,000 + 8,343                                   = 1,26,343
    //   RSU 24 months: eight tranches, 200 × $231.81 × ₹84.2 = 39,03,680.40
    //   chit 12 anniversaries: 4 + 12 ≥ month 10 → won, ₹0;
    //     owed (20 − 16) × 5,000                             = 20,000
    //   car one year at 15% declining                       = 8,50,000
    //   total 1,26,343 + 39,03,680.40 + 8,50,000 − 20,000    = 48,60,023.40 → ₹48,60,023
    await expect(
      hero(a).getByText("₹48,60,023", { exact: true }),
    ).toBeVisible();
    await a.goto("/accounts");
    await expect(row(a, text.ppf)).toContainText("₹1,26,343");
    await expect(row(a, text.ppf)).toContainText(
      "estimated from rates to 31 Mar",
    );
    await expect(row(a, text.rsu)).toContainText("₹39,03,680");
    await expect(row(a, text.rsu)).toContainText("200 unvested · not counted");
    await expect(row(a, text.chit)).toContainText("₹0");
    await expect(row(a, text.chit)).toContainText(
      "Won · ₹20,000 of instalments left",
    );
    await expect(
      a
        .getByRole("table", { name: "Loans & Debts" })
        .getByRole("button", { name: `${text.chit} · instalments left` }),
    ).toBeVisible();
    await expect(row(a, text.car)).toContainText("₹8,50,000");
    await expect(row(a, text.car)).toContainText(
      "estimated · depreciated from 15 Apr 2025",
    );

    // Both snapshots hold the estimates (the second is today's, shown live).
    await reopen(a, "/networth");
    await a
      .getByRole("group", { name: "Range" })
      .getByRole("button", { name: "All", exact: true })
      .click();
    await a.getByText("View as table").click();
    const rows = a
      .getByRole("table", { name: "Net worth by date" })
      .locator("tbody tr");
    await expect(rows).toHaveCount(2);
    const expected = [
      ["2025-04-15", "₹30,89,840"],
      ["2026-04-15", "₹48,60,023"],
    ];
    for (const [i, [date, net]] of expected.entries()) {
      await expect(rows.nth(i).getByRole("cell").nth(0)).toHaveText(date);
      await expect(rows.nth(i).getByRole("cell").nth(1)).toHaveText(net);
    }

    // B comes online on 15 Apr 2026 and works out the same figures from the same records.
    await expect(async () => {
      await reopen(b);
      await expect(
        hero(b).getByText("₹48,60,023", { exact: true }),
      ).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 60_000 });
    await b.goto("/accounts");
    await expect(row(b, text.ppf)).toContainText("₹1,26,343", {
      timeout: 30_000,
    });
    await expect(row(b, text.chit)).toContainText(
      "Won · ₹20,000 of instalments left",
    );
    await expect(row(b, text.car)).toContainText("₹8,50,000");
    // No device wrote a second snapshot for either day.
    expect(await count()).toBe(base + 8);

    // Estimates are computed on the device: every request stayed on the app's own origin,
    // and price requests are the fixed whole-universe URLs.
    expect(later.length).toBeGreaterThan(0);
    for (const line of new Set(later)) {
      const [, url] = line.split(" ");
      expect(url.startsWith(E2E_ORIGIN), line).toBe(true);
      if (url.includes("/api/prices/"))
        expect(line).toMatch(
          /^GET \S+\/api\/prices\/(universe\/[a-z]+\/(latest|oldest)|benchmark)$/,
        );
    }

    await expectNoLeaks(run, sql, [
      ...Object.values(text),
      '"type":"snapshot"',
      '"type":"transaction"',
      '"kind":"ppf"',
      '"kind":"rsu"',
      '"kind":"chitFund"',
      '"kind":"vehicle"',
      '"prizeMonth"',
      '"vestMonths"',
      '"depreciation"',
      ...[words, wordsB].map((w) => w.join(" ")),
    ]);
  } finally {
    await run.close();
    await sql.end();
  }
});

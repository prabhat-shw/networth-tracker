// M5 acceptance (#201; docs/phases/M5.md item 15). Playwright's clock walks one household
// through three check-ins (1 Jan, 1 Apr, 1 Jul 2026), so the daily snapshots are ones the app
// wrote itself and every figure below is hand-computed. The timeline draws each snapshot, and
// a lens picked on Home holds on Goals, Accounts and the timeline. A goal's status, progress,
// shortfall and required SIP match the fixture. A's allocation edit and auto-tag rule reach B
// through sync. XIRR matches the fixture. Price requests stay fixed public URLs, and no name,
// goal or transaction reaches a request, browser storage or a table.
import { expect, type Page, test } from "@playwright/test";
import { pairHousehold } from "./household";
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
  jan: "2026-01-01T10:00:00+05:30",
  apr: "2026-04-01T10:00:00+05:30",
  jul: "2026-07-01T10:00:00+05:30",
};

const hero = (page: Page) => page.getByRole("region", { name: "Net worth" });
const lensButton = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Whose net worth" })
    .getByRole("button", { name, exact: true });

async function setClock(pages: Page[], iso: string) {
  for (const p of pages) await p.context().clock.setSystemTime(new Date(iso));
}

async function reopen(page: Page, path = "/") {
  await page.goto(path);
  // Home shows the app heading; other screens their own title.
  const ready =
    path === "/" ? appHeading(page) : page.getByRole("heading", { level: 1 });
  await expect(ready).toBeVisible({ timeout: 30_000 });
}

async function addAccount(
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
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toBeHidden();
}

/** "Money in" from an account's transaction sheet (#198), dated in the past. */
async function moneyIn(
  page: Page,
  account: string,
  amount: string,
  date: string,
  note = "",
) {
  await page
    .getByRole("button", { name: `Transactions for ${account}` })
    .click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Add transaction" }).click();
  await sheet.getByLabel("Amount ₹").fill(amount);
  await sheet.getByLabel("Date").fill(date);
  if (note) await sheet.getByLabel("Description (optional)").fill(note);
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sheet.getByRole("button", { name: /^Edit / })).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
}

async function addGoal(
  page: Page,
  g: {
    name: string;
    target: string;
    date: string;
    sip?: string;
    rule?: string;
  },
) {
  await page.getByRole("button", { name: "Add a goal" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Name").fill(g.name);
  await form.getByLabel("Target ₹ (today's money)").fill(g.target);
  await form.getByLabel("Target date").fill(g.date);
  if (g.sip)
    await form.getByLabel("Investing now ₹/month (optional)").fill(g.sip);
  if (g.rule) {
    await form.getByText("Auto-tag rule (optional)").click();
    await form
      .getByLabel("Add a kind to the rule")
      .selectOption({ label: g.rule });
    await expect(form.getByLabel("Rule share %")).toHaveValue("100");
  }
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toBeHidden();
}

test("M5: timeline from snapshots, lens holds, goal fixture, allocations sync, XIRR, no leaks", async ({
  browser,
}) => {
  test.setTimeout(480_000);
  const run = profiles(browser);
  const sql = database();
  const tag = Date.now();
  const email = { a: newEmail("m5a"), b: newEmail("m5b") };
  const text = {
    savings: `Savings ${tag}`,
    fd: `Rainy FD ${tag}`,
    house: `House ${tag}`,
    emergency: `Emergency ${tag}`,
    note: `Bonus ${tag}`,
  };
  const priceRequests: string[] = [];

  try {
    const { a, b, words } = await pairHousehold(run, email.a, email.b);
    for (const p of [a, b])
      p.context().on("request", (r) => {
        const url = new URL(r.url());
        if (url.pathname.startsWith("/api/prices/"))
          priceRequests.push(
            `${r.method()} ${url.pathname}${url.search}${r.postData() ?? ""}`,
          );
      });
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

    // Check-in 1 (1 Jan): ₹1,00,000 in savings → the asset and the 1 Jan snapshot.
    await setClock([a, b], DAY.jan);
    await reopen(a);
    await addAccount(
      a,
      "Cash & Bank",
      "Bank account",
      text.savings,
      "1,00,000",
    );
    await settle(2);

    // Check-in 2 (1 Apr): the reload writes the 1 Apr snapshot (still ₹1,00,000). Then savings
    // grew to ₹1,30,000 with ₹20,000 added on 1 Feb, and a ₹50,000 FD opened today.
    await setClock([a, b], DAY.apr);
    await settle(3);
    await a.goto("/accounts");
    await a.getByRole("button", { name: text.savings, exact: true }).click();
    const edit = a.getByRole("dialog");
    await edit.getByLabel("Current value ₹").fill("1,30,000");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await expect(edit).toBeHidden();
    await moneyIn(a, text.savings, "20,000", "2026-02-01", text.note);
    await addAccount(a, "Deposits", "Fixed deposit", text.fd, "50,000");
    await moneyIn(a, text.fd, "50,000", "2026-04-01");
    await expect.poll(count, { timeout: 30_000 }).toBe(base + 6); // + FD, two transactions

    // Check-in 3 (1 Jul): today's snapshot; ₹1,80,000 live.
    await setClock([a, b], DAY.jul);
    await settle(7);
    await expect(hero(a).getByText("₹1,80,000", { exact: true })).toBeVisible();

    // Lens: "Me" on Home holds on Goals, Accounts and the timeline (in-app navigation; the
    // store is per device and never persisted, ADR-0071 §1).
    await lensButton(a, "Me").click();
    const title = (name: string) =>
      a.getByRole("heading", { level: 1, name, exact: true });
    for (const link of ["Goals", "Accounts"]) {
      await a.getByRole("link", { name: link, exact: true }).click();
      // The destination's own lens bar, not Home's before the route changes.
      await expect(title(link)).toBeVisible();
      await expect(lensButton(a, "Me")).toHaveAttribute("aria-pressed", "true");
      await a.goBack();
      await expect(appHeading(a)).toBeVisible();
    }
    await a
      .getByRole("link", { name: "Last 12 months: see it over time" })
      .click();
    await expect(title("Net worth over time")).toBeVisible();
    await expect(lensButton(a, "Me")).toHaveAttribute("aria-pressed", "true");
    // Every snapshot, then today's live figure; A owns everything, so Me = Household.
    await a.getByText("View as table").click();
    const table = a.getByRole("table", { name: "Net worth by date" });
    await expect(table.getByRole("columnheader", { name: "Me" })).toBeVisible();
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(3);
    const expected = [
      ["2026-01-01", "₹1,00,000"],
      ["2026-04-01", "₹1,00,000"],
      ["2026-07-01", "₹1,80,000"],
    ];
    for (const [i, [date, net]] of expected.entries()) {
      await expect(rows.nth(i).getByRole("cell").nth(0)).toHaveText(date);
      await expect(rows.nth(i).getByRole("cell").nth(1)).toHaveText(net);
    }

    // Goals. House: ₹10,00,000 today, 1 Jul 2031 (60 months), 6% inflation and 10% return
    // (the "Something else" defaults), ₹5,000/mo now. Emergency claims every FD by rule.
    await reopen(a, "/goals");
    await addGoal(a, {
      name: text.house,
      target: "10,00,000",
      date: "2031-07-01",
      sip: "5,000",
    });
    await addGoal(a, {
      name: text.emergency,
      target: "3,00,000",
      date: "2027-07-01",
      rule: "Fixed deposit",
    });

    // Allocation editor: all of savings to House.
    await a.goto("/accounts");
    await a
      .getByRole("button", { name: "Allocation: 100% Unallocated" })
      .first()
      .click();
    const editor = a.getByRole("dialog", { name: "Goal allocation" });
    await expect(editor.getByText(text.savings)).toBeVisible();
    await editor.getByLabel("Add goal tag").selectOption({ label: text.house });
    await expect(editor.getByLabel(`Percent for ${text.house}`)).toHaveValue(
      "100",
    );
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).toBeHidden();

    // The rule tags the FD, confirmed, in the bulk view.
    await reopen(a, "/accounts?untagged=1");
    await a
      .getByRole("button", { name: "Apply rules to 1 untagged account" })
      .click();
    await a.getByRole("button", { name: "Yes, tag 1" }).click();
    await expect(a.getByText("Everything is tagged to a goal.")).toBeVisible();

    // Hand-computed (half-up to the paisa, shown in whole rupees):
    //   inflated target = 10,00,000 × 1.06^5            = 13,38,225.58
    //   shortfall       = 13,38,225.58 − 1,30,000         = 12,08,225.58 → ₹12,08,226
    //   required SIP    = (13,38,225.58 − 1,30,000 × 1.1^5) ÷ FV-annuity(60, 1.1^(1/12) − 1)
    //                   = 14,744.53 (rounded up)         → ₹14,745
    //   progress        = ⌊1,30,000 ÷ 13,38,225.58⌋       = 9%
    //   projected       = 5,92,172.45 = 44% of target     → Off track (< 80%)
    await reopen(a, "/goals");
    await expect(
      a
        .getByRole("listitem", { name: "Unallocated" })
        .getByText("₹0", { exact: true }),
    ).toBeVisible();
    await a
      .getByRole("listitem")
      .filter({ hasText: text.house })
      .getByRole("link", { name: "Details" })
      .click();
    const detail = a.getByRole("region", { name: text.house });
    await expect(detail.getByText("Off track")).toBeVisible();
    await expect(
      detail.getByRole("progressbar", { name: "Progress to target" }),
    ).toHaveAttribute("aria-valuenow", "9");
    await expect(detail.getByText("₹12,08,226", { exact: true })).toBeVisible();
    await expect(detail.getByText("₹14,745", { exact: true })).toBeVisible();

    // XIRR (spreadsheet XIRR, days/365): −1,00,000 on 1 Jan (opening snapshot), −20,000 on
    // 1 Feb, −50,000 on 1 Apr, +1,80,000 on 1 Jul (today) → 14.797…% → "14.8% a year".
    await reopen(a, "/insights");
    await expect(
      a.getByText("Household, 1 Jan 2026 to 1 Jul 2026.", { exact: false }),
    ).toBeVisible();
    await expect(
      a.getByRole("listitem").filter({ hasText: /^Portfolio/ }),
    ).toContainText("14.8% a year");

    // B comes online on 1 Jul and sees A's allocation and rule after sync.
    await setClock([b], DAY.jul);
    await expect(async () => {
      await reopen(b, "/goals");
      await expect(
        b.getByText("₹1,80,000 earmarked of ₹1,80,000 net worth"),
      ).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 60_000 });
    await expect(
      b
        .getByRole("listitem", { name: "Unallocated" })
        .getByText("₹0", { exact: true }),
    ).toBeVisible();
    await b.goto("/accounts");
    await expect(
      b.getByRole("button", { name: `Allocation: 100% ${text.house}` }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      b.getByRole("button", { name: `Allocation: 100% ${text.emergency}` }),
    ).toBeVisible();
    // No device wrote a second snapshot for any day: still 7 + 2 goals.
    expect(await count()).toBe(base + 9);

    // Price requests: only fixed public URLs, no query, no body (ADR-0005).
    expect(priceRequests.length).toBeGreaterThan(0);
    for (const line of new Set(priceRequests))
      expect(line).toMatch(
        /^GET \/api\/prices\/(universe\/[a-z]+\/(latest|oldest)|benchmark)$/,
      );

    await expectNoLeaks(run, sql, [
      ...Object.values(text),
      '"type":"snapshot"',
      '"type":"goal"',
      '"type":"transaction"',
      '"autoTag"',
      '"kind":"bankAccount"',
      '"kind":"fixedDeposit"',
      ...[words, wordsB].map((w) => w.join(" ")),
    ]);
  } finally {
    await run.close();
    await sql.end();
  }
});

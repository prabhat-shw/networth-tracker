// User-guide screenshots, part 2 (#231, ADR-0087): accounts and joint ownership, prices (manual,
// stale, fresh), the lens, goals and earmarking, Home and the timeline. A made-up two-member
// household on the throwaway E2E stack; Playwright's clock walks it through three past check-ins
// so the timeline draws snapshots the app wrote itself (as in e2e/m5-acceptance.spec.ts). Prices
// are fixtures through the real ingest (e2e/prices.ts), never a real feed.
import { expect, type Page, test } from "@playwright/test";
import { pairHousehold } from "../e2e/household";
import {
  allFixtures,
  fixture,
  ingestFixtures,
  istDaysAgo,
} from "../e2e/prices";
import { appHeading, database, profiles, protectWithKit } from "../e2e/support";
import {
  addAccount,
  assertSynthetic,
  guideEmail,
  openForm,
  PHONE,
  quietBanners,
  setName,
  settled,
  shot,
} from "./shoot";

const DAY = 86_400_000;
/** 10:00 IST, `days` before now. */
const daysAgo = (days: number) =>
  new Date(
    `${new Date(Date.now() - days * DAY).toISOString().slice(0, 10)}T10:00:00+05:30`,
  );
const yearsAhead = (years: number) =>
  `${new Date().getFullYear() + years}-${new Date().toISOString().slice(5, 10)}`;

const FUND = {
  code: "990001",
  name: "Guide Nifty 50 Index Fund - Direct Plan - Growth",
};
/** Made-up funds with names, so the instrument picker has something to find. */
const amfi = (date: string) => ({
  ...fixture("amfi", date, {
    [FUND.code]: "245.6731",
    "990002": "88.12",
    "990003": "1012.5",
  }),
  names: {
    [FUND.code]: FUND.name,
    "990002": "Guide Nifty Next 50 Index Fund - Direct Plan - Growth",
    "990003": "Guide Liquid Fund - Regular Plan - Growth",
  },
});
const prices = (date: string) =>
  allFixtures(date).map((u) => (u.kind === "amfi" ? amfi(date) : u));

async function reopen(page: Page, path = "/") {
  await page.goto(path);
  const ready =
    path === "/" ? appHeading(page) : page.getByRole("heading", { level: 1 });
  await expect(ready).toBeVisible({ timeout: 30_000 });
}

async function addGoal(
  page: Page,
  name: string,
  target: string,
  date: string,
  sip = "",
  rule = "",
) {
  await page.getByRole("button", { name: "Add a goal" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Target ₹ (today's money)").fill(target);
  await form.getByLabel("Target date").fill(date);
  if (sip) await form.getByLabel("Investing now ₹/month (optional)").fill(sip);
  if (rule) {
    await form.getByText("Auto-tag rule (optional)").click();
    await form
      .getByLabel("Add a kind to the rule")
      .selectOption({ label: rule });
  }
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toBeHidden();
}

test("guide: accounts, prices, lens, goals, dashboard and timeline", async ({
  browser,
}, info) => {
  assertSynthetic(info.project.use.baseURL);
  test.setTimeout(600_000);
  const run = profiles(browser);
  const sql = database();
  const email = { a: guideEmail("asha"), b: guideEmail("ravi") };

  try {
    // No prices yet: the first values are typed by hand.
    await sql`delete from price_universes`;
    const { a, b } = await pairHousehold(run, email.a, email.b);
    for (const p of [a, b]) await p.setViewportSize(PHONE);
    await b.goto("/settings");
    await b.getByRole("button", { name: "Add a way back in" }).click();
    await protectWithKit(b, "Add a way back in");
    await reopen(b);
    await setName(b, "Ravi");
    await setName(a, "Asha");
    // Ravi waits offline-in-spirit, so no snapshot is dated by the real clock meanwhile.
    await b.goto("about:blank");

    const [{ householdId }] = await sql<{ householdId: string }[]>`
      select m.household_id as "householdId" from household_members m
      join "user" u on u.id = m.member_id where u.email = ${email.a}`;
    const count = async () =>
      (
        await sql`select id from records where household_id = ${householdId} and not deleted`
      ).length;
    // Every browser here shares one IP and the auth routes allow 30 calls a minute
    // (RATE_LIMITS): clear the throwaway counters before each burst of reloads.
    const unthrottle = () => sql`delete from rate_limit`;
    /** Runs `step` and waits until the server holds more live records than before it. */
    const grows = async (step: () => Promise<void>) => {
      const before = await count();
      await step();
      await expect.poll(count, { timeout: 30_000 }).toBeGreaterThan(before);
    };
    const at = (d: Date) => a.context().clock.setSystemTime(d);
    /** A check-in on day `d`: the first sync after the reload writes that day's snapshot. */
    const checkIn = (d: Date) =>
      grows(async () => {
        await at(d);
        await unthrottle();
        await reopen(a);
      });

    // Check-in 1, five months ago: a bank account, and an FD held jointly with Ravi.
    // (An empty household writes no snapshot; the reload after the accounts does.)
    const day1 = daysAgo(150);
    await at(day1);
    await reopen(a);
    await quietBanners(a);
    await a
      .getByRole("button", { name: /^(Add|Add your first account)$/ })
      .click();
    await expect(a.getByRole("dialog")).toBeVisible();
    await shot(a, "add-anything", false, a.getByRole("dialog"));
    await a.keyboard.press("Escape");
    await grows(() =>
      addAccount(
        a,
        "Cash & Bank",
        "Bank account",
        "Salary account",
        "1,40,000",
      ),
    );
    // "Owned by" offers Ravi once his profile has synced to this device.
    await expect(async () => {
      await unthrottle();
      await reopen(a);
      const form = await openForm(a, "Deposits", "Fixed deposit");
      await form.getByRole("button", { name: "Change" }).click();
      await form
        .getByRole("checkbox", { name: "Ravi" })
        .check({ timeout: 2_000 });
    }).toPass({ timeout: 90_000, intervals: [3_000] });
    const fd = a.getByRole("dialog");
    await fd.getByLabel("Name").fill("Joint FD");
    await fd.getByLabel("Current value ₹").fill("3,00,000");
    await expect(fd.getByText("Shares add up to 100%")).toBeVisible();
    await shot(
      a,
      "joint-ownership",
      false,
      fd.getByText("Shares add up to 100%"),
    );
    await grows(async () => {
      await fd.getByRole("button", { name: "Save", exact: true }).click();
      await expect(fd).toBeHidden();
    });
    // Day 1's snapshot was written by one of the reloads above (or this one).
    await unthrottle();
    await reopen(a);
    await settled(a);

    // Check-in 2, three months ago: the salary account grew; a PPF joins.
    await checkIn(daysAgo(90));
    await a.goto("/accounts");
    await a
      .getByRole("button", { name: "Salary account", exact: true })
      .click();
    const edit = a.getByRole("dialog");
    await edit.getByLabel("Current value ₹").fill("1,90,000");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await expect(edit).toBeHidden();
    await grows(() =>
      addAccount(a, "Retirement & Small Savings", "PPF", "PPF", "2,10,000"),
    );

    // Check-in 3, a month ago: an index fund, valued by hand while no prices exist.
    await checkIn(daysAgo(30));
    const mf = await openForm(a, "Investments", "Mutual fund");
    await mf.getByLabel("Name").fill("Index fund");
    await mf.getByLabel("Current value ₹").fill("4,50,000");
    await mf.getByLabel("Units held").fill("1850.442");
    await mf.getByLabel("Scheme code").fill(FUND.code);
    await expect(mf.getByText("Prices aren't downloaded yet")).toBeVisible();
    await shot(
      a,
      "manual-value",
      false,
      mf.getByText("Prices aren't downloaded yet"),
    );
    await grows(async () => {
      await mf.getByRole("button", { name: "Save", exact: true }).click();
      await expect(mf).toBeHidden();
    });
    await a.goto("about:blank");

    // Today. Ravi's phone gets a three-day-old price list: the stale warning.
    await at(new Date());
    await unthrottle();
    await ingestFixtures(prices(istDaysAgo(3)));
    await reopen(b, "/accounts");
    await expect(b.getByText(/stale · as of/).first()).toBeVisible({
      timeout: 30_000,
    });
    await quietBanners(b);
    await shot(b, "price-stale", false);
    await b.goto("about:blank");

    // Then yesterday's list: Asha's device values the fund from it.
    await ingestFixtures(prices(istDaysAgo(1)));
    await reopen(a, "/accounts");
    await expect(a.getByText(/^as of /).first()).toBeVisible({
      timeout: 30_000,
    });
    await settled(a);
    await shot(a, "accounts");
    const picker = await openForm(a, "Investments", "Mutual fund");
    await picker.getByLabel("Scheme code").fill("nifty");
    await expect(
      picker.getByRole("list", { name: "Scheme code matches" }),
    ).toBeVisible();
    await shot(
      a,
      "instrument-picker",
      false,
      picker.getByRole("list", { name: "Scheme code matches" }),
    );
    await a.keyboard.press("Escape");

    // Goals, an auto-tag rule, and the allocation editor.
    await reopen(a, "/goals");
    await addGoal(a, "Home down payment", "25,00,000", yearsAhead(5), "20,000");
    await addGoal(
      a,
      "Emergency fund",
      "3,00,000",
      yearsAhead(1),
      "",
      "Fixed deposit",
    );
    await reopen(a, "/accounts");
    await a
      .getByRole("row", { name: /Index fund/ })
      .getByRole("button", { name: /^Allocation/ })
      .click();
    const editor = a.getByRole("dialog", { name: "Goal allocation" });
    await editor
      .getByLabel("Add goal tag")
      .selectOption({ label: "Home down payment" });
    await shot(a, "allocation", false, editor);
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).toBeHidden();
    await reopen(a, "/accounts?untagged=1");
    await a
      .getByRole("button", { name: /^Apply rules to \d+ untagged/ })
      .click();
    await a.getByRole("button", { name: /^Yes, tag / }).click();
    await reopen(a, "/goals");
    await settled(a);
    await shot(a, "goals");
    await a
      .getByRole("listitem")
      .filter({ hasText: "Home down payment" })
      .getByRole("link", { name: "Details" })
      .click();
    await expect(
      a.getByRole("region", { name: "Home down payment" }),
    ).toBeVisible();
    await shot(a, "goal-detail", false);

    // Home, the lens, and the timeline.
    await reopen(a);
    await quietBanners(a);
    await settled(a);
    await shot(a, "home");
    const lens = a.getByRole("group", { name: "Whose net worth" });
    await lens.getByRole("button", { name: "Me", exact: true }).click();
    await shot(a, "lens", false);
    await lens.getByRole("button", { name: "Household", exact: true }).click();
    await a
      .getByRole("link", { name: "Last 12 months: see it over time" })
      .click();
    await expect(
      a.getByRole("heading", { level: 1, name: "Net worth over time" }),
    ).toBeVisible();
    await settled(a);
    await shot(a, "timeline");
  } finally {
    await run.close();
    await sql.end();
  }
});

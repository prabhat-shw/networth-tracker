// Home (#105, #138): zero-state until records exist, then the hero per lens and the sync indicator.
import { afterEach, describe, expect, it } from "vitest";
// Real styles, so the phone layout (hidden nudges, one-screen height) is what ships.
import "@/app/globals.css";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import type { PlainRecord } from "@/crypto/record-codec";
import { istDate } from "@/domain/records/snapshot";
import { useLensStore } from "@/features/lens/lens-store";
import type { KeySession } from "@/features/lock/key-session";
import { SyncProvider } from "@/features/sync/sync-provider";
import type { HouseholdSync, SyncStatus } from "@/sync/household-sync";
import { Home } from "./home";
import { SyncIndicator } from "./sync-status";

const NO_PRICES = {};

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const BALA = "0b000000-0000-4000-8000-0000000000b1";

let n = 0;
const record = (
  type: string,
  data: unknown,
  extra: Partial<PlainRecord> = {},
): PlainRecord => ({
  id: `1a000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  version: 1,
  deleted: false,
  type,
  schemaVersion: 1,
  data,
  modifiedAt: "2026-10-30T00:00:00.000Z",
  modifiedBy: ASHA,
  ...extra,
});

const common = (owners: { memberId: string; shareBps: number }[]) => ({
  owners,
  includeInNetWorth: true,
  tags: [],
  asOf: "2026-10-30",
  allocations: [],
});

// Household: 10L joint FD (50/50) + 2L Asha's PPF + 3L Bala's savings − 40K Asha's card.
const HOUSEHOLD = [
  record("member", { memberId: BALA, name: "Bala" }, { modifiedBy: BALA }),
  record("asset", {
    ...common([
      { memberId: ASHA, shareBps: 5000 },
      { memberId: BALA, shareBps: 5000 },
    ]),
    kind: "fixedDeposit",
    name: "Joint FD",
    value: 10_00_000_00,
    issuer: "bank",
    payout: "cumulative",
    taxSaver: false,
    autoRenew: false,
  }),
  record("asset", {
    ...common([{ memberId: ASHA, shareBps: 10_000 }]),
    kind: "ppf",
    name: "Asha PPF",
    value: 2_00_000_00,
    // Saved today, so the accrued estimate equals its value (ADR-0113 §2).
    asOf: istDate(new Date()),
  }),
  record("asset", {
    ...common([{ memberId: BALA, shareBps: 10_000 }]),
    kind: "bankAccount",
    name: "Bala Savings",
    value: 3_00_000_00,
    accountType: "savings",
  }),
  record("liability", {
    ...common([{ memberId: ASHA, shareBps: 10_000 }]),
    kind: "creditCard",
    name: "Card",
    value: 40_000_00,
  }),
];

const SYNCED: SyncStatus = {
  state: "synced",
  lastSyncedAt: null,
  pending: false,
};

function fakeSync(records: PlainRecord[], status = SYNCED): HouseholdSync {
  return {
    householdId: "h",
    userId: ASHA,
    records: () => records,
    write: async () => ({}) as never,
    status: () => status,
    universes: () => NO_PRICES,
    sync: async () => ({}) as never,
    subscribe: () => () => {},
    stop() {},
  };
}

const mount = (sync: HouseholdSync) =>
  render(
    <SyncProvider keys={{} as KeySession} userId={ASHA} start={() => sync}>
      <Home household={<p>household panel</p>} addMore={<p>add more</p>} />
    </SyncProvider>,
  );

// The lens is device-wide (ADR-0071 §1): start every test from Household.
afterEach(() => useLensStore.setState({ lens: "household" }));

describe("Home", () => {
  it("leads with the empty state and keeps the invite form out of view", async () => {
    const screen = await render(<Home household={<p>household panel</p>} />);
    await expect
      .element(screen.getByText("Your household net worth will show up here"))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Add your first account" }))
      .toBeDisabled();
    await expect
      .element(screen.getByText("household panel"))
      .not.toBeInTheDocument();
  });

  it("opens and closes the household panel from Invite a member", async () => {
    const screen = await render(<Home household={<p>household panel</p>} />);
    const action = screen.getByRole("button", { name: "Invite a member" });
    await expect.element(action).toHaveAttribute("aria-expanded", "false");
    await action.click();
    await expect.element(screen.getByText("household panel")).toBeVisible();
    await expect.element(action).toHaveAttribute("aria-expanded", "true");
    await action.click();
    await expect
      .element(screen.getByText("household panel"))
      .not.toBeInTheDocument();
  });

  it("replaces the zero-state with the household figure once records exist", async () => {
    const screen = await mount(fakeSync(HOUSEHOLD));
    await expect.element(screen.getByText("Household net worth")).toBeVisible();
    await expect.element(screen.getByText("₹14,60,000")).toBeVisible();
    await expect
      .element(screen.getByText("Assets ₹15,00,000 · Liabilities ₹40,000"))
      .toBeVisible();
    await expect.element(screen.getByText("add more")).toBeVisible();
    // The PPF accrues (ADR-0113), so the hero says some figures are estimates.
    await expect
      .element(screen.getByText(/estimated from their rates/))
      .toBeVisible();
    await expect
      .element(screen.getByText("Your household net worth will show up here"))
      .not.toBeInTheDocument();
  });

  it("subtracts a won chit's remaining instalments (#315)", async () => {
    // Asha's chit: 7 of 20 paid today, prize taken in month 7: 13 × ₹5,000 left.
    const chit = record("asset", {
      ...common([{ memberId: ASHA, shareBps: 10_000 }]),
      kind: "chitFund",
      name: "Chit",
      value: 35_000_00,
      asOf: istDate(new Date()),
      instalment: 5_000_00,
      monthsPaid: 7,
      monthsTotal: 20,
      prizeMonth: 7,
    });
    const screen = await mount(fakeSync([...HOUSEHOLD, chit]));
    await expect.element(screen.getByText("₹13,95,000")).toBeVisible();
    await expect
      .element(screen.getByText("Assets ₹15,00,000 · Liabilities ₹1,05,000"))
      .toBeVisible();
  });

  it("re-computes in place for Me and for each named member", async () => {
    const screen = await mount(fakeSync(HOUSEHOLD));
    const lens = screen.getByRole("group", { name: "Whose net worth" });
    await expect
      .element(lens.getByRole("button", { name: "Household" }))
      .toHaveAttribute("aria-pressed", "true");

    await lens.getByRole("button", { name: "Me" }).click();
    await expect.element(screen.getByText("Your net worth")).toBeVisible();
    await expect.element(screen.getByText("₹6,60,000")).toBeVisible(); // 5L + 2L − 40K

    await lens.getByRole("button", { name: "Bala" }).click();
    await expect.element(screen.getByText("Bala's net worth")).toBeVisible();
    await expect.element(screen.getByText("₹8,00,000")).toBeVisible(); // 5L + 3L
  });

  it("counts what it can and says what it couldn't read", async () => {
    const screen = await mount(
      fakeSync([...HOUSEHOLD, record("asset", { kind: "nonsense" })]),
    );
    await expect.element(screen.getByText("₹14,60,000")).toBeVisible();
    await expect
      .element(
        screen.getByText(/1 record couldn't be read and isn't counted\./),
      )
      .toBeInTheDocument();
  });

  it("shows the sync indicator from the running sync", async () => {
    const screen = await mount(
      fakeSync(HOUSEHOLD, { ...SYNCED, state: "recovery", pending: true }),
    );
    await expect.element(screen.getByText(/Changes are waiting/)).toBeVisible();
  });
});

const daysAgo = (d: number) => istDate(new Date(Date.now() - d * 86_400_000));
const yearsOn = (y: number) => `${Number(daysAgo(0).slice(0, 4)) + y}-01-01`;
const tot = (net: number) => ({ assets: net, liabilities: 0, net });
// A month-old check-in at ₹12,60,000 (Asha 4.6L, Bala 8L) against today's live ₹14,60,000.
const SNAPSHOT = record("snapshot", {
  date: daysAgo(40),
  household: tot(12_60_000_00),
  members: { [ASHA]: tot(4_60_000_00), [BALA]: tot(8_00_000_00) },
  formerMembers: tot(0),
  buckets: {},
  stale: false,
});
const goal = (name: string, targetDate: string, priority = 1) =>
  record("goal", {
    kind: "education",
    name,
    targetAmount: 50_00_000_00,
    targetDate,
    inflationBps: 1000,
    expectedReturnBps: 1200,
    priority,
    owners: [{ memberId: ASHA, shareBps: 10_000 }],
  });

describe("Home dashboard (#194)", () => {
  it("draws the month delta and a sparkline that opens the timeline", async () => {
    const screen = await mount(fakeSync([...HOUSEHOLD, SNAPSHOT]));
    await expect
      .element(screen.getByText("▲ +₹2,00,000 this month"))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /Last 12 months/ }))
      .toHaveAttribute("href", "/networth");

    await screen
      .getByRole("group", { name: "Whose net worth" })
      .getByRole("button", { name: "Me" })
      .click();
    await expect
      .element(screen.getByText("▲ +₹2,00,000 this month"))
      .toBeVisible(); // 4.6L → 6.6L
  });

  it("hides the delta and sparkline honestly with one point", async () => {
    const screen = await mount(fakeSync(HOUSEHOLD));
    await expect
      .element(screen.getByText("Your trend starts after two check-ins."))
      .toBeVisible();
    await expect
      .element(screen.getByText(/this month|since/))
      .not.toBeInTheDocument();
  });

  it("breaks assets down by bucket in the lens; each part opens Accounts filtered", async () => {
    const screen = await mount(fakeSync(HOUSEHOLD));
    const bar = screen.getByRole("region", { name: "Assets by type" });
    await expect
      .element(bar.getByRole("link", { name: /Deposits ₹10 L/ }))
      .toHaveAttribute("href", "/accounts?bucket=deposits");
    await expect
      .element(bar.getByRole("link", { name: /Cash & Bank ₹3 L/ }))
      .toHaveAttribute("href", "/accounts?bucket=cashBank");

    await screen
      .getByRole("group", { name: "Whose net worth" })
      .getByRole("button", { name: "Bala" })
      .click();
    await expect
      .element(bar.getByRole("link", { name: /Deposits ₹5 L/ }))
      .toBeVisible();
    await expect
      .element(bar.getByRole("link", { name: /Retirement/ }))
      .not.toBeInTheDocument();
  });

  it("ranks nudges and shows the top one with N more on a phone", async () => {
    await page.viewport(390, 844);
    const screen = await mount(
      fakeSync([
        ...HOUSEHOLD,
        SNAPSHOT,
        goal("College", yearsOn(10)),
        goal("Old trip", "2020-01-01", 2),
      ]),
    );
    const rail = screen.getByRole("complementary", { name: "Nudges" });
    await expect
      .element(rail.getByText(/₹14.6 L isn't earmarked to a goal/))
      .toBeVisible();
    await expect
      .element(rail.getByText(/College is off track/))
      .not.toBeVisible();
    await rail.getByRole("button", { name: "2 more" }).click();
    await expect.element(rail.getByText(/College is off track/)).toBeVisible();
    await expect
      .element(rail.getByText(/Old trip: its target date has passed/))
      .toBeVisible();
  });

  it("asks for a yearly revalue of a property, linking to its form", async () => {
    await page.viewport(1280, 800);
    const flat = record("asset", {
      ...common([{ memberId: ASHA, shareBps: 10_000 }]),
      kind: "realEstate",
      name: "Pune flat",
      value: 80_00_000_00,
      asOf: "2024-03-01",
      linkedLiabilityIds: [],
    });
    const screen = await mount(fakeSync([...HOUSEHOLD, flat]));
    const rail = screen.getByRole("complementary", { name: "Nudges" });
    await expect
      .element(rail.getByText(/Pune flat was last valued on 1 Mar 2024/))
      .toBeVisible();
    await expect
      .element(rail.getByRole("link", { name: "Update it" }))
      .toHaveAttribute("href", `/accounts#edit=${flat.id}`);
  });

  it("fits one unscrolled phone screen", async () => {
    await page.viewport(390, 844);
    const screen = await mount(
      fakeSync([...HOUSEHOLD, SNAPSHOT, goal("College", yearsOn(10))]),
    );
    await expect.element(screen.getByText(/this month/)).toBeVisible();
    // The page adds a ~100px title above Home; the rest of the screen is Home's.
    expect(screen.container.getBoundingClientRect().height).toBeLessThan(700);
  });
});

describe("SyncIndicator", () => {
  const at = (iso: string) => () => new Date(iso);

  it("is muted with the time of the last sync", async () => {
    const screen = await render(
      <SyncIndicator
        status={{ ...SYNCED, lastSyncedAt: new Date("2026-10-31T10:00:00Z") }}
        now={at("2026-10-31T10:02:30Z")}
      />,
    );
    await expect
      .element(screen.getByText(/Synced 2 min ago/))
      .toBeInTheDocument();
  });

  it("says what this device put back after a server restore", async () => {
    const screen = await render(
      <SyncIndicator status={{ ...SYNCED, restored: 1 }} />,
    );
    await expect
      .element(screen.getByText(/put back 1 newer record\./))
      .toBeInTheDocument();
  });

  it("says when a sync is running", async () => {
    const screen = await render(
      <SyncIndicator status={{ ...SYNCED, state: "syncing" }} />,
    );
    await expect.element(screen.getByText(/Syncing…/)).toBeInTheDocument();
  });

  it("treats offline as information, not an error", async () => {
    const screen = await render(
      <SyncIndicator status={{ ...SYNCED, state: "offline", pending: true }} />,
    );
    await expect
      .element(screen.getByText(/You're offline/))
      .toBeInTheDocument();
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  });

  it("points edits stuck behind the 409 at adding a recovery method", async () => {
    const screen = await render(
      <SyncIndicator
        status={{ ...SYNCED, state: "recovery", pending: true }}
      />,
    );
    await expect
      .element(screen.getByText(/Changes are waiting/))
      .toBeInTheDocument();
    await expect
      .element(screen.getByRole("link", { name: "Add one" }))
      .toHaveAttribute("href", "/settings");
  });

  it("renders nothing without a running sync", async () => {
    const screen = await render(<SyncIndicator />);
    expect(screen.container.textContent).toBe("");
  });
});

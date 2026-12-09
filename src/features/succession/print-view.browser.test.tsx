// Succession print (#248, ADR-0097 §6): what the paper holds, the confirm, and that printing
// sends nothing. `window.print` is stubbed to capture the page and title at that moment.
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import type { PlainRecord } from "@/crypto/record-codec";
import type { SuccessionData } from "@/domain/records/succession";
import { ASHA, BALA, balaProfile, fakeSync } from "@/features/add/test-sync";
import type { KeySession } from "@/features/lock/key-session";
import { SyncProvider } from "@/features/sync/sync-provider";
import { PRINT_TITLE } from "./print-confirm";
import { PrintView } from "./print-view";
import { SuccessionPage } from "./succession-page";

const PACKET_ID = "5a000000-0000-4000-8000-0000000000a1";
const packet: SuccessionData = {
  memberId: ASHA,
  whereThings: "Will in the steel almirah",
  whatToDo: "Call Ravi first",
  contacts: [{ name: "Ravi Iyer", role: "Lawyer", phone: "+91 98200 00000" }],
  reviewedOn: "2026-12-01",
};

const record = (
  id: string,
  type: string,
  data: unknown,
  by = ASHA,
): PlainRecord => ({
  id,
  version: 1,
  deleted: false,
  type,
  schemaVersion: 1,
  data,
  modifiedAt: "2026-12-01T00:00:00.000Z",
  modifiedBy: by,
});

const ashaProfile = record("1a000000-0000-4000-8000-0000000000a1", "member", {
  memberId: ASHA,
  name: "Asha",
});
const fd = record("2a000000-0000-4000-8000-0000000000a1", "asset", {
  owners: [
    { memberId: ASHA, shareBps: 5000 },
    { memberId: BALA, shareBps: 5000 },
  ],
  includeInNetWorth: true,
  institution: "State Bank",
  tags: [],
  notes: "Folio 778899",
  asOf: "2026-12-01",
  allocations: [],
  kind: "fixedDeposit",
  name: "Joint FD",
  value: 7_77_777_00,
  issuer: "bank",
  payout: "cumulative",
  taxSaver: false,
  autoRenew: false,
});

const textOf = (el: Element | null) => el?.textContent ?? "";

afterEach(() => vi.restoreAllMocks());

describe("PrintView", () => {
  const accounts = [
    {
      name: "Joint FD",
      kind: "Fixed deposit",
      side: "asset" as const,
      institution: "State Bank",
      owners: ["Asha", "Bala"],
      nominee: false,
    },
  ];

  it("holds the sections, contacts and, opted in, accounts without amounts", async () => {
    const screen = await render(
      <PrintView
        author="Asha"
        data={packet}
        printedOn="2026-12-09"
        accounts={accounts}
      />,
    );
    const text = textOf(screen.container);
    for (const s of [
      "If something happens to Asha",
      "Printed 2026-12-09 · Reviewed 2026-12-01",
      "Will in the steel almirah",
      "Call Ravi first",
      "Ravi Iyer",
      "+91 98200 00000",
      "Joint FD",
      "State Bank",
      "Asha, Bala",
      "Not encrypted. Replaces any earlier print.",
    ])
      expect(text).toContain(s);
    expect(text).not.toMatch(/₹|\d{6}|net worth|folio/i);
  });

  it("lists no account without the option", async () => {
    const screen = await render(
      <PrintView author="Asha" data={packet} printedOn="2026-12-09" />,
    );
    expect(textOf(screen.container)).not.toMatch(/My accounts|Fixed deposit/);
  });
});

describe("Print from the editor", () => {
  const mount = (records: PlainRecord[]) => {
    const fake = fakeSync(records);
    return {
      fake,
      screen: render(
        <SyncProvider
          keys={{} as KeySession}
          userId={ASHA}
          start={() => fake.sync}
        >
          <SuccessionPage />
        </SyncProvider>,
      ),
    };
  };
  const stored = (fake: ReturnType<typeof fakeSync>) =>
    fake.saved().find((r) => r.type === "succession")?.data as SuccessionData;

  it("cancelling prints nothing and keeps printedOn", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const { fake, screen: s } = mount([
      record(PACKET_ID, "succession", packet),
    ]);
    const screen = await s;
    await screen.getByRole("button", { name: "Print", exact: true }).click();
    await expect
      .element(screen.getByText(/A printed copy isn't encrypted/))
      .toBeVisible();
    await screen.getByRole("button", { name: "Cancel" }).click();
    await expect
      .element(screen.getByRole("button", { name: "Print", exact: true }))
      .toBeVisible();
    expect(print).not.toHaveBeenCalled();
    expect(stored(fake).printedOn).toBeUndefined();
    expect(
      document.querySelector('[data-testid="succession-print"]'),
    ).toBeNull();
  });

  it("prints under a generic title, sends nothing, then saves printedOn", async () => {
    const fetchSpy = vi.spyOn(window, "fetch");
    const xhr = vi.spyOn(XMLHttpRequest.prototype, "open");
    const beacon = vi.spyOn(navigator, "sendBeacon");
    let atPrint = { title: "", page: "" };
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      atPrint = {
        title: document.title,
        page: textOf(
          document.querySelector('[data-testid="succession-print"]'),
        ),
      };
    });
    document.title = "NetWorth";
    const { fake, screen: s } = mount([
      ashaProfile,
      balaProfile,
      fd,
      record(PACKET_ID, "succession", packet),
    ]);
    const screen = await s;
    await screen.getByRole("button", { name: "Print", exact: true }).click();
    await screen.getByLabelText("Add my accounts (no balances)").click();
    await screen.getByRole("button", { name: "Print now" }).click();

    await expect.poll(() => print.mock.calls.length).toBe(1);
    expect(atPrint.title).toBe(PRINT_TITLE);
    expect(document.title).toBe("NetWorth");
    expect(atPrint.page).toContain("If something happens to Asha");
    expect(atPrint.page).toContain("Joint FD");
    expect(atPrint.page).toContain("State Bank");
    expect(atPrint.page).not.toMatch(/777|778899|₹/);
    await expect
      .poll(() => stored(fake).printedOn)
      .toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(stored(fake).reviewedOn).toBe("2026-12-01");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhr).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
    // The print view is gone once printing is done.
    expect(
      document.querySelector('[data-testid="succession-print"]'),
    ).toBeNull();
  });
});

// Succession editor (#247, ADR-0097): write, save, reopen; others' packets read-only and
// collapsed; secret hints never block Save; the draft never reaches browser storage.
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import type { PlainRecord } from "@/crypto/record-codec";
import { ASHA, BALA, balaProfile, fakeSync } from "@/features/add/test-sync";
import type { KeySession } from "@/features/lock/key-session";
import { SyncProvider } from "@/features/sync/sync-provider";
import type { HouseholdSync } from "@/sync/household-sync";
import { SuccessionPage } from "./succession-page";

const ui = (sync: HouseholdSync) => (
  <SyncProvider keys={{} as KeySession} userId={ASHA} start={() => sync}>
    <SuccessionPage />
  </SyncProvider>
);
const mount = (sync: HouseholdSync) => render(ui(sync));

const balaPacket: PlainRecord = {
  id: "5b000000-0000-4000-8000-0000000000b1",
  version: 1,
  deleted: false,
  type: "succession",
  schemaVersion: 1,
  data: {
    memberId: BALA,
    whereThings: "Bala's will is with Ravi",
    contacts: [{ name: "Ravi Iyer", role: "Lawyer" }],
    reviewedOn: "2025-01-01",
  },
  modifiedAt: "2026-11-01T00:00:00.000Z",
  modifiedBy: BALA,
};

const storage = () =>
  JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("SuccessionPage", () => {
  it("writes, saves and reopens your note", async () => {
    const fake = fakeSync();
    const screen = await mount(fake.sync);
    await expect
      .element(screen.getByText("You haven't written one."))
      .toBeVisible();
    await expect
      .element(screen.getByText(/only a printed copy helps/))
      .toBeVisible();

    await screen
      .getByLabelText("Where things are")
      .fill("Will in the steel almirah, key with Amma");
    await screen.getByRole("button", { name: "Add a contact" }).click();
    await screen.getByLabelText("Name").fill("Ravi Iyer");
    await screen.getByLabelText("Phone").fill("+91 98200 00000");
    await screen.getByRole("button", { name: "Save" }).click();
    await expect.element(screen.getByText(/^Saved\./)).toBeVisible();

    const [saved] = fake.saved();
    expect(saved.type).toBe("succession");
    expect(saved.data).toMatchObject({
      memberId: ASHA,
      whereThings: "Will in the steel almirah, key with Amma",
      contacts: [{ name: "Ravi Iyer", phone: "+91 98200 00000" }],
    });
    expect(storage()).not.toMatch(/almirah|Ravi/);

    // Reopen: a fresh sync holding only what was saved.
    await screen.rerender(<p>closed</p>);
    const again = screen;
    await again.rerender(ui(fakeSync(fake.saved()).sync));
    await expect
      .element(again.getByLabelText("Where things are"))
      .toHaveValue("Will in the steel almirah, key with Amma");
    await expect.element(again.getByLabelText("Name")).toHaveValue("Ravi Iyer");
    expect(again.getByText("You haven't written one.").query()).toBeNull();
  });

  it("hints at a PIN but still saves", async () => {
    const fake = fakeSync();
    const screen = await mount(fake.sync);
    await screen.getByLabelText("What to do").fill("Locker PIN 4821");
    await expect
      .element(screen.getByText(/This looks like a password or PIN/))
      .toBeVisible();
    await screen.getByRole("button", { name: "Save" }).click();
    await expect.element(screen.getByText(/^Saved\./)).toBeVisible();
    expect(fake.saved()).toHaveLength(1);
  });

  it("refuses an empty note and a nameless contact", async () => {
    const fake = fakeSync();
    const screen = await mount(fake.sync);
    await screen.getByRole("button", { name: "Save" }).click();
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Write something in at least one section first.");
    await screen.getByRole("button", { name: "Add a contact" }).click();
    await screen.getByLabelText("Phone").fill("98200 00000");
    await screen.getByRole("button", { name: "Save" }).click();
    await expect
      .element(screen.getByText("Each contact needs a name."))
      .toBeVisible();
    expect(fake.saved()).toHaveLength(0);
  });

  it("shows another member's note read-only and collapsed until tapped", async () => {
    const screen = await mount(fakeSync([balaProfile, balaPacket]).sync);
    const summary = screen.getByText("Bala's note");
    await expect.element(summary).toBeVisible();
    expect(screen.getByText(/only a printed copy helps/).query()).toBeNull();
    await expect
      .element(screen.getByText("Bala's will is with Ravi"))
      .not.toBeVisible();

    await summary.click();
    await expect
      .element(screen.getByText("Bala's will is with Ravi"))
      .toBeVisible();
    await expect
      .element(screen.getByText(/^Reviewed \d+ months ago$/))
      .toBeInTheDocument();
    // Only your own form is editable: one textarea pair, none filled with Bala's text.
    expect(screen.getByRole("textbox").all()).toHaveLength(2);
  });

  it("reaches every control by keyboard", async () => {
    const screen = await mount(fakeSync([balaProfile, balaPacket]).sync);
    await screen.getByRole("button", { name: "Add a contact" }).click();
    (document.activeElement as HTMLElement | null)?.blur();
    const reached = new Set<string>();
    for (let i = 0; i < 12; i++) {
      await userEvent.tab();
      const a = document.activeElement as HTMLElement;
      reached.add(a.getAttribute("aria-label") ?? a.textContent ?? a.id);
    }
    expect([...reached].join("|")).toMatch(/Remove contact 1/);
    expect([...reached].join("|")).toMatch(/Add a contact/);
    expect([...reached].join("|")).toMatch(/Save/);
    expect([...reached].join("|")).toMatch(/Bala's note/);
  });
});

// Bank statement onto a picked account (#265, ADR-0110): legs added once, the closing
// balance becomes the value, nothing created. Synthetic rows only (ADR-0098 §11).
import { beforeEach, describe, expect, it } from "vitest";
import type { PlainRecord } from "@/crypto/record-codec";
import { ASHA, fakeSync, mount } from "@/features/add/test-sync";
import { universes } from "@/parsers/cas/cas-fixture";
import { ImportPage } from "./import-page";
import { SAVED_MAPPINGS_KEY } from "./saved-mappings";

const ACCOUNT = "1a000000-0000-4000-8000-000000000001";
const savings: PlainRecord = {
  id: ACCOUNT,
  version: 1,
  deleted: false,
  type: "asset",
  schemaVersion: 1,
  data: {
    kind: "bankAccount",
    name: "Test Savings",
    institution: "Sample Bank",
    accountType: "savings",
    value: 100000,
    asOf: "2026-03-31",
    owners: [{ memberId: ASHA, shareBps: 10_000 }],
    includeInNetWorth: true,
    tags: [],
    allocations: [],
  },
  modifiedAt: "2026-03-31T00:00:00.000Z",
  modifiedBy: ASHA,
};

const CSV = [
  "Date,Narration,Debit,Credit,Balance",
  "01/04/2026,Opening balance,,,1000.00",
  "02/04/2026,UPI coffee,120.00,,880.00",
  "02/04/2026,UPI coffee,120.00,,760.00",
  "03/04/2026,Salary,,50000.00,50760.00",
].join("\r\n");
const file = () => new File([CSV], "bank.csv", { type: "text/csv" });

describe("ImportPage: bank statement", () => {
  beforeEach(() => localStorage.removeItem(SAVED_MAPPINGS_KEY));

  it("adds the legs to the account and moves its balance, once", async () => {
    const { sync, saved } = fakeSync([savings], universes);
    const screen = await mount(sync, <ImportPage />);
    await screen.getByLabelText("Choose a file").upload(file());
    await screen.getByLabelText("Date format").selectOptions("DD/MM/YYYY");
    await screen.getByRole("button", { name: "Use these columns" }).click();

    await expect
      .element(screen.getByRole("heading", { name: "Add a bank statement" }))
      .toHaveFocus();
    await expect
      .element(screen.getByLabelText("Bank account"))
      .toHaveValue(ACCOUNT);
    await expect.element(screen.getByText("3 new transactions.")).toBeVisible();
    await expect
      .element(screen.getByText(/Balance becomes .*50,760.* as of 2026-04-03/))
      .toBeVisible();
    await screen.getByRole("button", { name: "Add 3 transactions" }).click();
    await expect
      .element(
        screen.getByText(/Imported: 0 new records, 1 update, 3 transactions/),
      )
      .toBeVisible();

    const records = saved();
    const legs = records.filter((r) => r.type === "transaction");
    expect(legs.map((r) => r.data)).toEqual([
      {
        kind: "out",
        date: "2026-04-02",
        amount: 12000,
        description: "UPI coffee",
        accountId: ACCOUNT,
      },
      {
        kind: "out",
        date: "2026-04-02",
        amount: 12000,
        description: "UPI coffee",
        accountId: ACCOUNT,
      },
      {
        kind: "in",
        date: "2026-04-03",
        amount: 5000000,
        description: "Salary",
        accountId: ACCOUNT,
      },
    ]);
    expect(records.filter((r) => r.type === "asset")).toHaveLength(1);
    expect(records.find((r) => r.id === ACCOUNT)?.data).toMatchObject({
      name: "Test Savings",
      value: 5076000,
      asOf: "2026-04-03",
    });

    // The same file again: the saved columns are used and nothing is new.
    const again = await mount(sync, <ImportPage />);
    await again.getByLabelText("Choose a file").upload(file());
    await expect
      .element(again.getByRole("button", { name: "Nothing new to add" }))
      .toBeDisabled();
    await expect
      .element(again.getByText("The balance is already up to date."))
      .toBeVisible();
  });
});

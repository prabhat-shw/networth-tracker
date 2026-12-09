import { describe, expect, it } from "vitest";
import type { TypedRecords } from "@/domain/records/typed";
import { printAccounts } from "./print";

const ME = "me";
const YOU = "you";
const names: Record<string, string> = { me: "Asha", you: "Bala" };

const ok = (value: unknown) => ({
  id: "x",
  modifiedAt: "2026-12-01T00:00:00Z",
  modifiedBy: ME,
  result: { status: "ok", value, upgraded: false },
});

const typed = {
  asset: [
    ok({
      kind: "fixedDeposit",
      name: "SBI FD",
      institution: "SBI",
      value: 5_00_000_00,
      owners: [
        { memberId: ME, shareBps: 5000 },
        { memberId: YOU, shareBps: 5000 },
      ],
      nominees: [{ kind: "member", memberId: YOU }],
      notes: "folio 12345/67",
    }),
    ok({
      kind: "bankAccount",
      name: "Axis savings",
      value: 1_00_000_00,
      last4: "4321",
      owners: [{ memberId: ME, shareBps: 10_000 }],
    }),
    ok({
      kind: "cash",
      name: "Bala's cash",
      value: 10_000_00,
      owners: [{ memberId: YOU, shareBps: 10_000 }],
    }),
    {
      id: "y",
      modifiedAt: "",
      modifiedBy: ME,
      result: { status: "invalid", issues: [] },
    },
  ],
  liability: [
    ok({
      kind: "loan",
      name: "Home loan",
      institution: "HDFC",
      outstanding: 40_00_000_00,
      owners: [{ memberId: ME, shareBps: 10_000 }],
    }),
  ],
} as unknown as Pick<TypedRecords, "asset" | "liability">;

describe("printAccounts", () => {
  const list = printAccounts(typed, ME, (id) => names[id]);

  it("lists what the author owns, assets first, by name", () => {
    expect(list).toEqual([
      {
        name: "Axis savings",
        kind: "Bank account",
        side: "asset",
        institution: undefined,
        owners: ["Asha"],
        nominee: false,
      },
      {
        name: "SBI FD",
        kind: "Fixed deposit",
        side: "asset",
        institution: "SBI",
        owners: ["Asha", "Bala"],
        nominee: true,
      },
      {
        name: "Home loan",
        kind: "Loan",
        side: "liability",
        institution: "HDFC",
        owners: ["Asha"],
      },
    ]);
  });

  it("carries no value, note, last four digits or folio", () => {
    const text = JSON.stringify(list);
    for (const leak of ["500000", "4321", "folio", "12345", "40000"])
      expect(text).not.toContain(leak);
  });
});

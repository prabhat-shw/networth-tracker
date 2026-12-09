import { describe, expect, it } from "vitest";
import type { CasTransaction } from "./cams-lines";
import { casMovements } from "./movements";

const row = (
  type: CasTransaction["type"],
  units: string | null,
  amount: number | null,
): CasTransaction => ({
  date: "2024-01-05",
  type,
  description: type,
  amount,
  units,
  nav: null,
  balance: null,
});

describe("casMovements", () => {
  it("maps CAS types onto movement types", () => {
    const types = casMovements([
      row("purchase", "1", 100),
      row("sip", "1", 100),
      row("switchIn", "1", 100),
      row("dividendReinvest", "0.1", 10),
      row("redemption", "-1", -100),
      row("switchOut", "-1", -100),
      row("dividendPayout", null, 50),
      row("stampDuty", null, 1),
      row("stt", null, 1),
      row("other", "1", 100),
    ]).map((m) => m.type);
    expect(types).toEqual([
      "buy",
      "buy",
      "buy",
      "reinvest",
      "sell",
      "sell",
      "payout",
      "ignore",
      "ignore",
      "ignore",
    ]);
  });

  it("ignores a row missing the units or amount it needs", () => {
    const [noUnits, noAmount] = casMovements([
      row("purchase", null, 100),
      row("redemption", "-1", null),
    ]);
    expect(noUnits?.type).toBe("ignore");
    expect(noAmount).toMatchObject({ type: "ignore", units: "-1", amount: 0 });
  });
});

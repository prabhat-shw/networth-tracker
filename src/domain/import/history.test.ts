import { describe, expect, it } from "vitest";
import { type Movement, replayHistory } from "./history";

const m = (
  date: string,
  type: Movement["type"],
  units: string,
  amount: number,
  description?: string,
): Movement => ({ date, type, units, amount, description });

/*
 * Hand-computed FIFO (synthetic):
 *   2017-06-15 buy  100     units  ₹1,000.00   → lot A
 *   2019-01-10 buy   50.5   units ₹60,600.00   → lot B (₹1,200/unit)
 *   2020-03-01 buy   33.333 units ₹50,000.00   → lot C
 *   2020-05-01 sell 120 units: all of A (100) + 20 of B → B keeps 30.5 units, ₹36,600.00
 *   2021-01-01 sell 40.5 units: rest of B (30.5) + 10 of C
 *     C's sold cost = floor(5 000 000 × 10 / 33.333) = 1 500 015 paise
 *     C keeps 23.333 units, 5 000 000 − 1 500 015 = 3 499 985 paise
 */
const FIFO: Movement[] = [
  m("2017-06-15", "buy", "100", 100_000, "Purchase"),
  m("2019-01-10", "buy", "50.5", 6_060_000, "SIP"),
  m("2019-01-10", "ignore", "0", 30, "Stamp Duty"),
  m("2020-03-01", "buy", "33.333", 5_000_000, "Switch In"),
  m("2020-05-01", "sell", "-120", -15_000_000, "Redemption"),
  m("2020-05-01", "ignore", "0", 150, "STT"),
  m("2020-08-01", "payout", "0", 50_000, "IDCW paid"),
  m("2021-01-01", "sell", "-40.5", -7_000_000, "Redemption"),
];

describe("replayHistory", () => {
  it("replays FIFO to the paisa and the unit", () => {
    const h = replayHistory({ movements: FIFO, closingUnits: "23.333" });
    expect(h.reconciled).toBe(true);
    expect(h.reasons).toEqual([]);
    expect(h.lots).toEqual([
      { quantity: "23.333", cost: 3_499_985, acquired: "2020-03-01" },
    ]);
    expect(h.legs).toEqual([
      {
        kind: "in",
        date: "2017-06-15",
        amount: 100_000,
        description: "Purchase",
      },
      { kind: "in", date: "2019-01-10", amount: 6_060_000, description: "SIP" },
      {
        kind: "in",
        date: "2020-03-01",
        amount: 5_000_000,
        description: "Switch In",
      },
      {
        kind: "out",
        date: "2020-05-01",
        amount: 15_000_000,
        description: "Redemption",
      },
      {
        kind: "out",
        date: "2020-08-01",
        amount: 50_000,
        description: "IDCW paid",
      },
      {
        kind: "out",
        date: "2021-01-01",
        amount: 7_000_000,
        description: "Redemption",
      },
    ]);
  });

  it("keeps a part-sold lot's remaining cost", () => {
    const h = replayHistory({
      movements: FIFO.slice(0, 6),
      closingUnits: "63.833",
    });
    expect(h.lots).toEqual([
      { quantity: "30.5", cost: 3_660_000, acquired: "2019-01-10" },
      { quantity: "33.333", cost: 5_000_000, acquired: "2020-03-01" },
    ]);
  });

  it("sorts by date but keeps the statement's same-day order", () => {
    const h = replayHistory({
      movements: [
        m("2024-02-01", "sell", "5", 600),
        m("2024-01-01", "buy", "10", 1_000),
        m("2024-02-01", "buy", "1", 120),
      ],
      closingUnits: "6",
    });
    expect(h.reconciled).toBe(true);
    expect(h.lots).toEqual([
      { quantity: "5", cost: 500, acquired: "2024-01-01" },
      { quantity: "1", cost: 120, acquired: "2024-02-01" },
    ]);
    expect(h.legs.map((l) => l.kind)).toEqual(["in", "out", "in"]);
  });

  it("makes a lot but no leg for a reinvested dividend", () => {
    const h = replayHistory({
      movements: [
        m("2024-01-01", "buy", "10", 1_000),
        m("2024-03-01", "reinvest", "0.25", 30),
      ],
      closingUnits: "10.25",
    });
    expect(h.lots).toHaveLength(2);
    expect(h.legs).toHaveLength(1);
  });

  it("writes no lots when the replay misses the closing units, but keeps the legs", () => {
    const h = replayHistory({ movements: FIFO, closingUnits: "30" });
    expect(h.reconciled).toBe(false);
    expect(h.lots).toBeUndefined();
    expect(h.legs).toHaveLength(6);
    expect(h.reasons[0]).toMatch(/23\.333.*30.*from inception/);
  });

  it("refuses an oversell", () => {
    const h = replayHistory({
      movements: [
        m("2024-01-01", "buy", "1", 100),
        m("2024-02-01", "sell", "2", 250),
      ],
      closingUnits: "0",
    });
    expect(h.reconciled).toBe(false);
    expect(h.lots).toBeUndefined();
    expect(h.reasons).toEqual([
      "The sale on 2024-02-01 sells more units than held; lots need a statement from inception.",
    ]);
    expect(h.legs).toHaveLength(2);
  });

  it("refuses a statement that does not start from zero", () => {
    const h = replayHistory({
      movements: [m("2024-01-01", "buy", "1", 100)],
      openingUnits: "4",
      closingUnits: "5",
    });
    expect(h.reconciled).toBe(false);
    expect(h.reasons[0]).toMatch(/opens with 4 units/);
  });

  it("refuses unreadable units", () => {
    const h = replayHistory({
      movements: [m("2024-01-01", "buy", "1.123456789", 100)],
      closingUnits: "1.123456789",
    });
    expect(h.reconciled).toBe(false);
  });

  it("gives an early lot no 2018 value and says so", () => {
    const h = replayHistory({
      movements: FIFO.slice(0, 1),
      closingUnits: "100",
    });
    expect(h.lots?.[0]).not.toHaveProperty("fmv2018");
    expect(h.notes[0]).toMatch(/31 Jan 2018/);
  });

  it("skips zero-amount legs and trims descriptions to 120 characters", () => {
    const h = replayHistory({
      movements: [
        m("2024-01-01", "buy", "1", 0, "Bonus"),
        m("2024-01-02", "buy", "1", 100, "x".repeat(200)),
      ],
      closingUnits: "2",
    });
    expect(h.legs).toHaveLength(1);
    expect(h.legs[0]?.description).toHaveLength(120);
    expect(h.lots?.[0]?.cost).toBe(0);
  });

  it("reconciles a fully redeemed folio to no lots", () => {
    const h = replayHistory({
      movements: [
        m("2024-01-01", "buy", "1", 100),
        m("2024-02-01", "sell", "1", 90),
      ],
      closingUnits: "0.000",
    });
    expect(h.reconciled).toBe(true);
    expect(h.lots).toEqual([]);
  });
});

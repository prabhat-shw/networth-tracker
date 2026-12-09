import { describe, expect, it } from "vitest";
import { type LegKey, legFingerprint, legFingerprints, newLegs } from "./legs";

const sip: LegKey = { kind: "in", date: "2024-01-05", amount: 500_000 };
const sale: LegKey = { kind: "out", date: "2024-03-01", amount: 120_000 };

describe("legFingerprint", () => {
  it("is account + date + kind + amount + occurrence", () => {
    expect(legFingerprint(sip, "acc1")).toBe("acc1|2024-01-05|in|500000|0");
    expect(legFingerprint(sip, "acc1", 1)).toBe("acc1|2024-01-05|in|500000|1");
  });

  it("numbers identical legs in order", () => {
    expect(legFingerprints([sip, sale, sip], "a")).toEqual([
      "a|2024-01-05|in|500000|0",
      "a|2024-03-01|out|120000|0",
      "a|2024-01-05|in|500000|1",
    ]);
  });
});

describe("newLegs", () => {
  it("imports two identical same-day SIPs once each", () => {
    expect(newLegs([], [sip, { ...sip }], "a")).toHaveLength(2);
  });

  it("adds nothing on a re-import", () => {
    const incoming = [sip, { ...sip }, sale];
    expect(newLegs(incoming, incoming, "a")).toEqual([]);
  });

  it("adds only the extra twin when one already exists", () => {
    const extra = { ...sip, description: "second" };
    expect(newLegs([sip], [sip, extra], "a")).toEqual([extra]);
  });

  it("ignores another account's legs", () => {
    expect(newLegs([{ ...sip, accountId: "b" }], [sip], "a")).toEqual([sip]);
    expect(newLegs([{ ...sip, accountId: "a" }], [sip], "a")).toEqual([]);
  });
});

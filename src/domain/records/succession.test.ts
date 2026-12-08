import { describe, expect, it } from "vitest";
import { FIRST_KID } from "@/crypto/household";
import { generateDataKey } from "@/crypto/keys";
import { encodeRecord } from "@/crypto/record-codec";
import { MAX_ENVELOPE_BYTES } from "@/server/records-push";
import {
  MAX_CONTACTS,
  MAX_SECTION_CHARS,
  type SuccessionData,
  successionData,
} from "./succession";
import { prepareWrite, type StoredRecord, typeRecords } from "./typed";

const ASHA = "0a000000-0000-4000-8000-0000000000a1";
const BALA = "0b000000-0000-4000-8000-0000000000b1";

const packet = (over: Partial<SuccessionData> = {}): SuccessionData => ({
  memberId: ASHA,
  whereThings: "Will and FD receipts: steel almirah, top shelf.",
  contacts: [{ name: "Ravi Kumar", role: "CA", phone: "+91 98765 43210" }],
  reviewedOn: "2026-12-01",
  ...over,
});

const ok = (data: unknown) => successionData.safeParse(data).success;

describe("succession schema (ADR-0097)", () => {
  it("accepts a packet with any one section or a contact", () => {
    expect(ok(packet())).toBe(true);
    expect(ok(packet({ whereThings: undefined }))).toBe(true);
    expect(
      ok({
        memberId: ASHA,
        whatToDo: "Call Ravi",
        contacts: [],
        reviewedOn: "2026-12-01",
      }),
    ).toBe(true);
    expect(ok(packet({ whereThings: undefined, contacts: [] }))).toBe(false);
  });

  it("refuses empty sections rather than counting them as filled", () => {
    expect(ok(packet({ whereThings: "   ", contacts: [] }))).toBe(false);
  });

  it("caps each field", () => {
    const at = (n: number) => "x".repeat(n);
    expect(ok(packet({ whereThings: at(MAX_SECTION_CHARS) }))).toBe(true);
    expect(ok(packet({ whereThings: at(MAX_SECTION_CHARS + 1) }))).toBe(false);
    expect(ok(packet({ whatToDo: at(MAX_SECTION_CHARS + 1) }))).toBe(false);
    for (const [field, max] of [
      ["name", 80],
      ["role", 80],
      ["phone", 32],
      ["note", 200],
    ] as const) {
      const contact = { name: "Ravi", [field]: at(max) };
      expect(ok(packet({ contacts: [contact] }))).toBe(true);
      expect(
        ok(packet({ contacts: [{ ...contact, [field]: at(max + 1) }] })),
      ).toBe(false);
    }
  });

  it("allows at most 12 contacts", () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ name: `C${i}` }));
    expect(MAX_CONTACTS).toBe(12);
    expect(ok(packet({ contacts: many(12) }))).toBe(true);
    expect(ok(packet({ contacts: many(13) }))).toBe(false);
  });

  it("is strict and checks ids and dates", () => {
    expect(ok({ ...packet(), password: "x" })).toBe(false);
    expect(
      ok(packet({ contacts: [{ name: "Ravi", email: "r@x" } as never] })),
    ).toBe(false);
    expect(ok(packet({ memberId: "asha" }))).toBe(false);
    expect(ok(packet({ reviewedOn: "01-12-2026" }))).toBe(false);
    expect(ok(packet({ printedOn: "2026-12-02" }))).toBe(true);
    expect(ok(packet({ printedOn: "yesterday" }))).toBe(false);
    const { reviewedOn: _, ...noReview } = packet();
    expect(ok(noReview)).toBe(false);
  });
});

const rec = (data: unknown, modifiedBy: string): StoredRecord => ({
  id: "5f1c2a7e-0000-4000-8000-000000000001",
  type: "succession",
  schemaVersion: 1,
  data,
  modifiedAt: "2026-12-01T10:00:00.000Z",
  modifiedBy,
});

describe("typeRecords: succession", () => {
  it("lists the author's own packet", () => {
    const t = typeRecords([rec(packet(), ASHA)]);
    expect(t.succession.map((e) => e.result.status)).toEqual(["ok"]);
  });

  it("reads a packet saved by anyone but its member as an error entry", () => {
    const t = typeRecords([rec(packet(), BALA)]);
    expect(t.succession[0].result).toEqual({
      status: "invalid",
      issues: ["memberId: written by another member"],
    });
  });

  it("never saves over another member's packet", () => {
    expect(() =>
      prepareWrite("succession", packet(), rec(packet(), BALA)),
    ).toThrow();
    expect(prepareWrite("succession", packet())).toMatchObject({
      type: "succession",
      schemaVersion: 1,
    });
  });
});

describe("succession size", () => {
  // The worst case per UTF-16 unit, as sealed JSON: an astral character (2 units, 4 bytes),
  // a 3-byte BMP character (Indian scripts, ₹), or a control character JSON escapes (6 bytes).
  it.each([
    ["4-byte characters", "😀"],
    ["3-byte characters", "₹"],
    ["escaped control characters", "\u0001"],
  ])("seals the largest packet in %s under MAX_ENVELOPE_BYTES", async (_, ch) => {
    const fill = (units: number) =>
      `a${ch.repeat((units - 1) / ch.length)}`.padEnd(units, "a");
    const largest = successionData.parse({
      memberId: ASHA,
      whereThings: fill(MAX_SECTION_CHARS),
      whatToDo: fill(MAX_SECTION_CHARS),
      contacts: Array.from({ length: MAX_CONTACTS }, () => ({
        name: fill(80),
        role: fill(80),
        phone: fill(32),
        note: fill(200),
      })),
      reviewedOn: "2026-12-01",
      printedOn: "2026-12-01",
    });
    const sealed = await encodeRecord(
      { householdId: "hh-1", kid: FIRST_KID, key: await generateDataKey() },
      {
        id: "5f1c2a7e-0000-4000-8000-000000000001",
        version: 1,
        deleted: false,
        type: "succession",
        schemaVersion: 1,
        data: largest,
        modifiedAt: "2026-12-01T10:00:00.000Z",
        modifiedBy: ASHA,
      },
    );
    expect(sealed.ciphertext.length).toBeLessThanOrEqual(MAX_ENVELOPE_BYTES);
  });
});

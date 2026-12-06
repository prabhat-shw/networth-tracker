import { describe, expect, it } from "vitest";
import { parseOwners } from "./owners";

describe("parseOwners", () => {
  it("reads names and shares into basis points", () => {
    expect(parseOwners("Me 50; Asha 50")).toEqual({
      ok: true,
      owners: [
        { name: "Me", shareBps: 5000 },
        { name: "Asha", shareBps: 5000 },
      ],
    });
    expect(parseOwners(" Me 33.34%, Asha  33.33 ; Ravi Kumar 33.33 ")).toEqual({
      ok: true,
      owners: [
        { name: "Me", shareBps: 3334 },
        { name: "Asha", shareBps: 3333 },
        { name: "Ravi Kumar", shareBps: 3333 },
      ],
    });
  });

  it("reads blank as just me, and a lone name as 100%", () => {
    expect(parseOwners("  ")).toEqual({
      ok: true,
      owners: [{ name: "Me", shareBps: 10_000 }],
    });
    expect(parseOwners("Asha")).toEqual({
      ok: true,
      owners: [{ name: "Asha", shareBps: 10_000 }],
    });
  });

  it("gives a reason for shares that don't add up or can't be read", () => {
    const reason = (cell: string) => {
      const r = parseOwners(cell);
      return r.ok ? null : r.reason;
    };
    expect(reason("Me 50; Asha 40")).toBe(
      "Owners: shares add up to 90%, not 100%",
    );
    expect(reason("Me 50; Asha")).toBe("Owners: Asha has no share");
    expect(reason("Me 50; me 50")).toBe("Owners: me is listed twice");
    expect(reason("Me 0; Asha 100")).toMatch(/can't read Me's share/);
    expect(reason("Me 50.123; Asha 49.877")).toBeNull(); // rounds to 2 places
    expect(reason("50")).toBe('Owners: "50" has no name');
  });
});

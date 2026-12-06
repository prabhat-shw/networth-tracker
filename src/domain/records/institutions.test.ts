import { describe, expect, it } from "vitest";
import { knownInstitutions, MAX_INSTITUTIONS } from "./institutions";

describe("knownInstitutions", () => {
  it("lists each name once, most used first, then A–Z", () => {
    expect(
      knownInstitutions([
        { institution: "SBI" },
        { institution: "Zerodha" },
        { institution: "HDFC Bank" },
        { institution: "SBI" },
        {},
      ]),
    ).toEqual(["SBI", "HDFC Bank", "Zerodha"]);
  });

  it("merges case and spacing, keeping the commonest spelling", () => {
    expect(
      knownInstitutions([
        { institution: "hdfc bank" },
        { institution: "HDFC  Bank " },
        { institution: "HDFC Bank" },
      ]),
    ).toEqual(["HDFC Bank"]);
  });

  it("skips blanks and caps the list", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({
      institution: `Bank ${String(i).padStart(2, "0")}`,
    }));
    const out = knownInstitutions([...many, { institution: "   " }]);
    expect(out).toHaveLength(MAX_INSTITUTIONS);
    expect(out[0]).toBe("Bank 00");
  });
});

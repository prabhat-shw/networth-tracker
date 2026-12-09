// Synthetic header lines only (ADR-0098 §11).
import { describe, expect, it } from "vitest";
import { detectStatement } from "./detect";
import { lineText, type PdfLine } from "./lines";

const page = (n: number, ...texts: string[]): PdfLine[] =>
  texts.map((text, k) => ({
    page: n,
    y: 800 - k * 12,
    cells: [{ x: 40, text }],
  }));

describe("detectStatement", () => {
  it("knows the CAMS + KFintech CAS", () => {
    expect(
      detectStatement(
        page(
          1,
          "Consolidated Account Statement",
          "CAMS Mailback",
          "01-Apr-2024 To 31-Mar-2025",
        ),
      ),
    ).toBe("cams");
    expect(
      detectStatement(
        page(
          1,
          "Consolidated Account Statement",
          "issued by KFin Technologies Limited",
        ),
      ),
    ).toBe("cams");
  });

  it("knows the depository statements before the generic phrase", () => {
    expect(
      detectStatement(page(1, "NSDL Consolidated Account Statement", "CAMS")),
    ).toBe("nsdl");
    expect(
      detectStatement(
        page(
          1,
          "National Securities Depository Limited",
          "Consolidated Account Statement",
        ),
      ),
    ).toBe("nsdl");
    expect(
      detectStatement(
        page(
          1,
          "Central Depository Services (India) Limited",
          "Consolidated Account Statement",
        ),
      ),
    ).toBe("cdsl");
    // The first depository named on the page wins.
    expect(
      detectStatement(
        page(
          1,
          "Central Depository Services (India) Limited",
          "National Securities Depository",
        ),
      ),
    ).toBe("cdsl");
  });

  it("reads only the first page", () => {
    const lines = [
      ...page(1, "Consolidated Account Statement", "CAMS"),
      ...page(2, "Holdings at National Securities Depository"),
    ];
    expect(detectStatement(lines)).toBe("cams");
  });

  it("says unknown when unsure", () => {
    expect(detectStatement([])).toBe("unknown");
    expect(detectStatement(page(1, "Consolidated Account Statement"))).toBe(
      "unknown",
    );
    expect(detectStatement(page(1, "Account Statement", "CAMS"))).toBe(
      "unknown",
    );
    expect(
      detectStatement(
        page(
          1,
          "NSDL and Central Depository Services statement, National Securities Depository",
        ),
      ),
    ).toBe("unknown");
    expect(detectStatement("junk" as unknown as PdfLine[])).toBe("unknown");
    expect(detectStatement([null] as unknown as PdfLine[])).toBe("unknown");
  });
});

describe("lineText", () => {
  it("joins cells with one space and survives a malformed line", () => {
    expect(
      lineText({
        page: 1,
        y: 0,
        cells: [
          { x: 1, text: " a " },
          { x: 2, text: "b\tc" },
        ],
      }),
    ).toBe("a b c");
    expect(lineText({ page: 1 } as unknown as PdfLine)).toBe("");
  });
});

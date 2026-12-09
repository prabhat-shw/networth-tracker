import { describe, expect, it } from "vitest";
import { groupLines, lineText, type PlacedText } from "./lines";

const at = (page: number, x: number, y: number, text: string): PlacedText => ({
  page,
  x,
  y,
  text,
});

describe("groupLines", () => {
  it("orders lines top to bottom and cells left to right", () => {
    const lines = groupLines([
      at(1, 300, 40, "1,234.50"),
      at(1, 50, 20, "Statement"),
      at(1, 50, 40, "Opening balance"),
    ]);
    expect(lines).toEqual([
      { page: 1, y: 20, cells: [{ x: 50, text: "Statement" }] },
      {
        page: 1,
        y: 40,
        cells: [
          { x: 50, text: "Opening balance" },
          { x: 300, text: "1,234.50" },
        ],
      },
    ]);
  });

  it("joins baselines within the tolerance, measured from the line's first item", () => {
    const lines = groupLines([
      at(1, 10, 100, "a"),
      at(1, 20, 101.5, "b"),
      at(1, 30, 102, "c"),
      at(1, 40, 102.5, "d"),
    ]);
    expect(lines.map(lineText)).toEqual(["a b c", "d"]);
    expect(lines[1].y).toBe(102.5);
  });

  it("takes a custom tolerance", () => {
    const items = [at(1, 10, 100, "a"), at(1, 20, 104, "b")];
    expect(groupLines(items)).toHaveLength(2);
    expect(groupLines(items, 5)).toHaveLength(1);
  });

  it("never joins lines across pages, and orders pages", () => {
    const lines = groupLines([at(2, 10, 50, "two"), at(1, 10, 50, "one")]);
    expect(lines.map((l) => [l.page, lineText(l)])).toEqual([
      [1, "one"],
      [2, "two"],
    ]);
  });

  it("trims text and drops blank or unplaced items", () => {
    const lines = groupLines([
      at(1, 10, 10, "  Folio  "),
      at(1, 15, 10, " "),
      at(1, 20, 10, ""),
      at(1, Number.NaN, 10, "lost"),
      at(1, 10, Number.POSITIVE_INFINITY, "lost"),
    ]);
    expect(lines).toEqual([
      { page: 1, y: 10, cells: [{ x: 10, text: "Folio" }] },
    ]);
  });

  it("returns nothing for no text", () => {
    expect(groupLines([])).toEqual([]);
  });
});

describe("lineText", () => {
  it("joins cells with single spaces", () => {
    expect(
      lineText({
        page: 1,
        y: 0,
        cells: [
          { x: 0, text: "Units" },
          { x: 90, text: "12.345" },
        ],
      }),
    ).toBe("Units 12.345");
  });
});

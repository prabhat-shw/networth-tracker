import { describe, expect, it } from "vitest";
import { CSV_CAPS, CsvError, readCsv, sniffDelimiter } from "./csv";

const rows = (input: string | Uint8Array) => readCsv(input).rows;

function fails(input: string | Uint8Array, code: string, caps = CSV_CAPS) {
  try {
    readCsv(input, { caps });
  } catch (e) {
    expect(e).toBeInstanceOf(CsvError);
    expect((e as CsvError).code).toBe(code);
    return (e as CsvError).message;
  }
  throw new Error("expected a CsvError");
}

describe("readCsv", () => {
  it("reads plain fields and line ends of every kind", () => {
    expect(rows("a,b\r\nc,d\ne,f\rg,h")).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e", "f"],
      ["g", "h"],
    ]);
  });

  it("ignores trailing empty lines but keeps inner blank ones", () => {
    expect(rows("a,b\n\nc,d\n\r\n")).toEqual([
      ["a", "b"],
      ["", ""],
      ["c", "d"],
    ]);
    expect(rows("")).toEqual([]);
    expect(rows("\n\n")).toEqual([]);
  });

  it("reads quoted fields, escaped quotes and newlines inside quotes", () => {
    expect(rows('"a,1","say ""hi""","line\r\nbreak",""\nx,y,z,w')).toEqual([
      ["a,1", 'say "hi"', "line\r\nbreak", ""],
      ["x", "y", "z", "w"],
    ]);
  });

  it("keeps empty fields, including a trailing one", () => {
    expect(rows("a,,c,\n,,,")).toEqual([
      ["a", "", "c", ""],
      ["", "", "", ""],
    ]);
  });

  it("pads ragged rows so the grid is rectangular", () => {
    expect(rows("Statement\nDate,Amount,Balance\n01/04/2026,10")).toEqual([
      ["Statement", "", ""],
      ["Date", "Amount", "Balance"],
      ["01/04/2026", "10", ""],
    ]);
  });

  it("strips a UTF-8 BOM from text and from bytes", () => {
    expect(rows("﻿a,b")).toEqual([["a", "b"]]);
    const bytes = new TextEncoder().encode("﻿Date,₹ Amount\n1,2");
    expect(bytes[0]).toBe(0xef);
    expect(rows(bytes)).toEqual([
      ["Date", "₹ Amount"],
      ["1", "2"],
    ]);
  });

  it("refuses bytes that are not UTF-8", () => {
    fails(new Uint8Array([0x61, 0x2c, 0xff, 0xfe]), "not-utf8");
  });

  it("refuses an unterminated quote, naming the line, not the content", () => {
    const msg = fails('a,b\nc,"secret\nmore', "unterminated-quote");
    expect(msg).toContain("line 2");
    expect(msg).not.toContain("secret");
  });

  it("refuses stray quotes", () => {
    expect(fails('a,b\n"x"y,z', "stray-quote")).toContain("line 2");
    expect(fails('a,b"c', "stray-quote")).not.toContain("b");
    fails('"a" ,b', "stray-quote");
  });

  it("counts lines inside quoted fields for error positions", () => {
    expect(fails('"a\nb\r\nc",d\ne"f', "stray-quote")).toContain("line 4");
  });

  it("enforces the size, row and column caps", () => {
    const caps = { maxBytes: 10, maxRows: 2, maxColumns: 3 };
    fails("x".repeat(11), "too-large", caps);
    fails(new Uint8Array(11), "too-large", caps);
    fails("€€€€", "too-large", caps); // 4 chars, 12 UTF-8 bytes
    fails("a\nb\nc", "too-many-rows", caps);
    expect(readCsv("a\nb\n\n\n", { caps }).rows).toEqual([["a"], ["b"]]);
    fails("a\n\nb", "too-many-rows", caps);
    expect(fails("a,b,c,d", "too-many-columns", caps)).toContain("line 1");
  });

  it("has the default caps of ADR-0098 §8", () => {
    expect(CSV_CAPS).toEqual({
      maxBytes: 20 * 1024 * 1024,
      maxRows: 100_000,
      maxColumns: 200,
    });
    fails("a\n".repeat(100_001), "too-many-rows");
    fails(`${",".repeat(200)}\n`, "too-many-columns");
    expect(rows(",".repeat(199))[0]).toHaveLength(200);
  });

  it("reads semicolon and tab files, and takes a delimiter given", () => {
    expect(rows("a;b;c,d\n1;2")).toEqual([
      ["a", "b", "c,d"],
      ["1", "2", ""],
    ]);
    expect(rows("a\tb\n1\t2,5")).toEqual([
      ["a", "b"],
      ["1", "2,5"],
    ]);
    expect(readCsv("a;b,c", { delimiter: "," }).rows).toEqual([["a;b", "c"]]);
  });

  it("round-trips random grids (fuzz)", () => {
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    const alphabet = ['"', ",", "\n", "\r\n", "a", "₹", " ", "1", ";"];
    for (let t = 0; t < 200; t++) {
      const width = 1 + rand(5);
      const grid = Array.from({ length: 1 + rand(6) }, () =>
        Array.from({ length: width }, () =>
          Array.from({ length: rand(6) }, () => alphabet[rand(9)]).join(""),
        ),
      );
      grid[0][0] ||= "h"; // a lone blank last row would be dropped as a trailing line
      grid[grid.length - 1][0] ||= "z";
      const text = grid
        .map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(","))
        .join(rand(2) ? "\r\n" : "\n");
      expect(readCsv(text, { delimiter: "," }).rows).toEqual(grid);
    }
  });

  it("never throws anything but CsvError on random input (fuzz)", () => {
    let seed = 11;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    const alphabet = ['"', ",", ";", "\t", "\n", "\r", "x", "﻿"];
    for (let t = 0; t < 500; t++) {
      const text = Array.from(
        { length: rand(40) },
        () => alphabet[rand(8)],
      ).join("");
      try {
        const { rows: grid } = readCsv(text);
        const width = grid[0]?.length;
        for (const r of grid) expect(r).toHaveLength(width);
      } catch (e) {
        expect(e).toBeInstanceOf(CsvError);
      }
    }
  });
});

describe("sniffDelimiter", () => {
  it("counts only outside quotes on the first line that has any", () => {
    expect(sniffDelimiter('"a;b;c",d,e\n1;2;3;4;5')).toBe(",");
    expect(sniffDelimiter("Account statement\n\nDate;Amount;Balance")).toBe(
      ";",
    );
    expect(sniffDelimiter("Date\tNarration\tAmount,INR")).toBe("\t");
    expect(sniffDelimiter('"multi\nline;;;",x\n')).toBe(",");
  });

  it("defaults to a comma", () => {
    expect(sniffDelimiter("")).toBe(",");
    expect(sniffDelimiter("one column\nonly")).toBe(",");
    expect(sniffDelimiter("a,b;c")).toBe(",");
  });
});

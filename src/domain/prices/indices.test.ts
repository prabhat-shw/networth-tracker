import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NIFTY_50, parseIndexClose } from "./indices";
import { lookup, universe } from "./universe";

const AT = "2026-12-04T18:00:00.000Z";
// An excerpt of NSE's real ind_close_all file for 4 Dec 2026 (public data).
const file = readFileSync(
  new URL("./fixtures/nse-indices-2026-12-04.csv", import.meta.url),
  "utf8",
);

describe("parseIndexClose", () => {
  it("prices every index by its closing value, keyed by upper-cased name", () => {
    const { universe: u, skipped } = parseIndexClose(file, AT);
    expect(universe.parse(u)).toEqual(u);
    expect(u).toMatchObject({
      kind: "index",
      date: "2026-12-04",
      currency: "INR",
    });
    expect(u.prices[NIFTY_50]).toBe("25698.9");
    expect(u.prices["NIFTY BANK"]).toBe("64118.75");
    // A futures total-return index is a different index, kept under its own name.
    expect(u.prices["NIFTY 50 FUTURES TR INDEX"]).toBe("27663.65");
    expect(Object.keys(u.prices)).toHaveLength(5);
    // "…Corporate Group Index - Tata Group" is longer than a code may be.
    expect(skipped).toBe(1);
    expect(u.dates).toBeUndefined();
  });

  it("skips bad and repeated rows, and keeps a row's own date when it differs", () => {
    const text = [
      "Index Name,Index Date,Closing Index Value",
      "Nifty 50,04-12-2026,25698.9",
      "Nifty 50,04-12-2026,1",
      "Nifty Bank,4-12-2026,64118.75",
      "Nifty IT,04-12-2026,-",
      "Nifty Auto,03-12-2026,27000",
      "Nifty Pharma,04-12-2026,22000.5",
      "",
    ].join("\r\n");
    const { universe: u, skipped } = parseIndexClose(`﻿${text}`, AT);
    expect(u.prices).toEqual({
      [NIFTY_50]: "25698.9",
      "NIFTY AUTO": "27000",
      "NIFTY PHARMA": "22000.5",
    });
    expect(u.dates).toEqual({ "NIFTY AUTO": "2026-12-03" });
    expect(skipped).toBe(3);
  });

  it("refuses another file, or one with no closes", () => {
    expect(() => parseIndexClose("<html>blocked</html>", AT)).toThrow(
      RangeError,
    );
    expect(() =>
      parseIndexClose("Index Name,Index Date,Closing Index Value\n", AT),
    ).toThrow(/no index closes/);
  });

  it("is never an instrument a holding can be priced from", () => {
    const u = parseIndexClose(file, AT).universe;
    // `lookup` takes instrument sources only; the index universe isn't one.
    // @ts-expect-error: "index" is not an InstrumentSource
    lookup({ index: u }, { source: "index", code: NIFTY_50 });
  });
});

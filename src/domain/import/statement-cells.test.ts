import { describe, expect, it } from "vitest";
import {
  DATE_FORMATS,
  drCrSign,
  parseAmount,
  parseDate,
} from "./statement-cells";

describe("parseDate", () => {
  it.each([
    ["31/03/2026", "DD/MM/YYYY", "2026-03-31"],
    ["1/4/2026", "DD/MM/YYYY", "2026-04-01"],
    ["31-03-2026", "DD-MM-YYYY", "2026-03-31"],
    ["31/03/26", "DD/MM/YY", "2026-03-31"],
    ["2026-03-31", "YYYY-MM-DD", "2026-03-31"],
    ["2026-03-31T09:15:00", "YYYY-MM-DD", "2026-03-31"],
    ["31-Mar-2026", "DD-Mon-YYYY", "2026-03-31"],
    ["05-sept-2026", "DD-Mon-YYYY", "2026-09-05"],
    ["31 MAR 2026", "DD Mon YYYY", "2026-03-31"],
    ["1 Apr, 2026", "DD Mon YYYY", "2026-04-01"],
    [" 29/02/2028 10:05 AM ", "DD/MM/YYYY", "2028-02-29"],
  ] as const)("%s as %s", (raw, format, iso) => {
    expect(parseDate(raw, format)).toBe(iso);
  });

  it.each([
    ["31/02/2026", "DD/MM/YYYY"],
    ["29/02/2026", "DD/MM/YYYY"],
    ["00/01/2026", "DD/MM/YYYY"],
    ["12/13/2026", "DD/MM/YYYY"],
    ["2026-02-30", "YYYY-MM-DD"],
    ["31-Foo-2026", "DD-Mon-YYYY"],
    ["31-March-2026", "DD-Mon-YYYY"],
    ["", "DD/MM/YYYY"],
    ["Opening balance", "DD/MM/YYYY"],
  ] as const)("refuses %s as %s", (raw, format) => {
    expect(parseDate(raw, format)).toBeNull();
  });

  it("reads only the format named, never guessing the order", () => {
    expect(parseDate("31-03-2026", "DD/MM/YYYY")).toBeNull();
    expect(parseDate("2026-03-31", "DD-MM-YYYY")).toBeNull();
    expect(parseDate("31/03/2026", "DD/MM/YY")).toBeNull();
    expect(parseDate("03/04/2026", "DD/MM/YYYY")).toBe("2026-04-03");
  });

  it("knows every format it lists", () => {
    for (const f of DATE_FORMATS) expect(parseDate("nonsense", f)).toBeNull();
  });
});

describe("parseAmount", () => {
  it.each([
    ["1,23,456.78", 12_345_678],
    ["123,456.78", 12_345_678],
    ["1234.5", 123_450],
    ["0.00", 0],
    ["₹ 1,000", 100_000],
    ["Rs.250.00", 25_000],
    ["INR 99", 9_900],
    ["-1,500.25", -150_025],
    ["(1,500.25)", -150_025],
    ["1,500.25 Dr", -150_025],
    ["1,500.25 Cr", 150_025],
    ["1500Dr.", -150_000],
    ["+10", 1_000],
    ["-0.00", 0],
  ])("%s → %d paise", (raw, paise) => {
    expect(parseAmount(raw)).toBe(paise);
  });

  it("is undefined for a blank cell", () => {
    expect(parseAmount("")).toBeUndefined();
    expect(parseAmount("   ")).toBeUndefined();
    expect(parseAmount("-")).toBeUndefined();
  });

  it.each([
    "abc",
    "18,50",
    "1.234",
    "1,500 Dr Cr",
    "-(5)",
    "(5) Dr",
    "-5 Cr",
    "1e5",
  ])("refuses %s", (raw) => {
    expect(parseAmount(raw)).toBeNull();
  });
});

describe("drCrSign", () => {
  it("reads common indicators", () => {
    expect(drCrSign("DR")).toBe(-1);
    expect(drCrSign(" Dr. ")).toBe(-1);
    expect(drCrSign("D")).toBe(-1);
    expect(drCrSign("Debit")).toBe(-1);
    expect(drCrSign("CR")).toBe(1);
    expect(drCrSign("c")).toBe(1);
    expect(drCrSign("Credit")).toBe(1);
    expect(drCrSign("")).toBeNull();
    expect(drCrSign("x")).toBeNull();
  });
});

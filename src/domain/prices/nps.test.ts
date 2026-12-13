// Synthetic NPS NAV files (no real file is committed): the layout follows the CRA file's
// documented columns, NAV date, PFM id, PFM name, scheme id, scheme name, NAV.
import { describe, expect, it } from "vitest";
import { parseNps, readings } from "./nps";
import { universe } from "./universe";

const AT = "2026-12-11T18:00:00.000Z";

const HEADED = [
  "NAV Date,PFM Id,PFM Name,Scheme Id,Scheme Name,NAV",
  "12/11/2026,PFM001,SBI Pension Funds,SM001001,SBI PENSION FUND SCHEME - CENTRAL GOVT,45.1234",
  '12/11/2026,PFM008,"Fixture Pension Fund, Ltd",SM008001,"FIXTURE SCHEME E - TIER I",38.5678',
  "12/11/2026,PFM008,Fixture Pension Fund,SM008002,FIXTURE SCHEME C - TIER I,abc",
  "12/11/2026,PFM008,Fixture Pension Fund,BAD,FIXTURE SCHEME G - TIER I,22.1",
  "12/10/2026,PFM008,Fixture Pension Fund,SM008003,FIXTURE SCHEME G - TIER I,22.1",
  "12/11/2026,PFM001,SBI Pension Funds,SM001001,SBI PENSION FUND SCHEME - CENTRAL GOVT,99",
].join("\r\n");

describe("parseNps", () => {
  it("reads a headed file for the day asked, skipping bad rows", () => {
    const { universe: u, skipped } = parseNps(HEADED, "2026-12-11", AT);
    expect(u).toEqual({
      kind: "nps",
      date: "2026-12-11",
      fetchedAt: AT,
      source: "NPS CRA NAV file",
      currency: "INR",
      prices: { SM001001: "45.1234", SM008001: "38.5678" },
      names: {
        SM001001: "SBI PENSION FUND SCHEME - CENTRAL GOVT",
        SM008001: "FIXTURE SCHEME E - TIER I",
      },
    });
    // Bad NAV, bad id, another day, a repeated id.
    expect(skipped).toBe(4);
    expect(universe.safeParse(u).success).toBe(true);
  });

  it("reads a file without a header by position, DD/MM dates too", () => {
    const text = "11/12/2026,PFM001,SBI,sm001001,SCHEME CG,45.1234\n";
    expect(parseNps(text, "2026-12-11", AT).universe.prices).toEqual({
      SM001001: "45.1234",
    });
  });

  it("fails loudly when nothing prices that day", () => {
    expect(() => parseNps(HEADED, "2026-12-12", AT)).toThrow(RangeError);
    expect(() => parseNps("", "2026-12-11", AT)).toThrow(RangeError);
    expect(() => parseNps("<html>Not found</html>", "2026-12-11", AT)).toThrow(
      RangeError,
    );
  });
});

describe("readings", () => {
  it("lists every date a cell could mean", () => {
    expect(readings("12/11/2026")).toEqual(["2026-11-12", "2026-12-11"]);
    expect(readings("1-2-2026")).toEqual(["2026-02-01", "2026-01-02"]);
    expect(readings("2026-12-11")).toEqual(["2026-12-11"]);
    expect(readings("11-Dec-2026")).toEqual(["2026-12-11"]);
    expect(readings("Dec 11")).toEqual([]);
  });
});

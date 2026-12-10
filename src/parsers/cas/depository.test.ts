// Synthetic statements only: every name, DP id, folio, PAN and ISIN below is invented (ADR-0098 §11).
import { describe, expect, it } from "vitest";
import { parseDepository } from "./depository";
import { detectStatement } from "./detect";
import type { PdfLine } from "./lines";

/** Builds lines; `|` splits a line into cells, `---` starts a new page. */
function pdf(...rows: string[]): PdfLine[] {
  let page = 1;
  let y = 800;
  const out: PdfLine[] = [];
  for (const row of rows) {
    if (row === "---") {
      page++;
      y = 800;
      continue;
    }
    const cells = row
      .split("|")
      .map((text, k) => ({ x: 40 + k * 90, text: text.trim() }));
    out.push({ page, y, cells });
    y -= 12;
  }
  return out;
}

const NSDL = pdf(
  "NSDL Consolidated Account Statement",
  "Statement for the period from 01-Nov-2024 to 30-Nov-2024",
  "ASHA TESTPERSON",
  "1 Sample Street, Testville 000000",
  "PAN: ZZZZZ9999Z",
  "Summary of value of holdings",
  "NSDL Demat Account | DP ID: IN301234 Client ID: 10000001 | 19,57,202.18",
  "NSDL Demat Account",
  "DP Name: SAMPLE BROKING LIMITED",
  "DP ID: IN301234 Client ID: 10000001",
  "Equities (E)",
  "ISIN | Stock Symbol | Company Name | Face Value (₹) | No. of Shares | Market Price (₹) | Value (₹)",
  "INE000A01011 | TESTCO | Testco Industries Limited | 10.00 | 50 | 1,234.55 | 61,727.50",
  "INE111B01012 | SAMPLEBANK | Sample Bank Limited | 1.00 | 1,20,000 | 15.25 | 18,30,000.00",
  " | | NEW EQUITY SHARES",
  "Page 1 of 3",
  "---",
  "NSDL Consolidated Account Statement",
  "ISIN | Stock Symbol | Company Name | Face Value (₹) | No. of Shares | Market Price (₹) | Value (₹)",
  "IN9222C01013 | PARTCO | Partco Limited Partly Paid | 10.00 | 3 | 100.00 | 300.00",
  "Sub Total | 18,92,027.50",
  "Mutual Funds (M)",
  "ISIN | ISIN Description | No. of Units | NAV (₹) | Value (₹)",
  "INF000A01AB4 | Alpha Test Nifty 50 ETF | 200.000 | 250.1234 | 50,024.68",
  "Sub Total | 50,024.68",
  "Corporate Bonds",
  "INE222C07015 | Testco Finance 8.50% NCD 2027 | 5 | 1,000.00 | 5,000.00",
  "Government Securities",
  "IN0020990011 | 7.26% GS 2033 | 100 | 101.50 | 10,150.00",
  "Total | 19,57,202.18",
  "CDSL Demat Account",
  "DP Name: OTHER DP LIMITED",
  "DP ID: 12081600 Client ID: 20000002",
  "Equities (E)",
  "ISIN | Company Name | Face Value | No. of Shares | Market Price | Value",
  "INE000A01011 | Testco Industries Limited | 10.00 | 10 | 1,234.55 | 12,345.50",
  "Transactions for the period",
  "ISIN | Security | Date | Particulars | Debit | Credit | Balance",
  "INE000A01011 | Testco Industries Limited | 05-Nov-2024 | By Purchase | - | 10 | 60",
  "---",
  "Mutual Fund Folios (F)",
  "ISIN | ISIN Description | Folio No. | No. of Units | Average Cost Per Unit (₹) | Total Cost (₹) | Current NAV per unit (₹) | Current Value (₹) | Unrealised Profit/(Loss) (₹) | Annualised Return (%)",
  "Alpha Test Mutual Fund",
  "INF000A01AA3 | Alpha Test Flexi Cap Fund - Direct Plan - Growth | 1234567/89 | 1,183.456 | 108.5432 | 1,28,456.78 | 130.1234 | 1,53,995.32 | 25,538.54 | 12.34",
  "Beta Sample Mutual Fund",
  "INF111B01BC5 | Beta Sample Liquid Fund - | 99887766 | 10.000 | 1,000.0000 | 10,000.00 | 1,001.5000 | 10,015.00 | 15.00 | 6.50",
  " | Direct Plan - Growth",
  "Total | 1,38,456.78 | 1,64,010.32 | 25,553.54",
  "Page 3 of 3",
);

const CDSL = pdf(
  "CDSL Consolidated Account Statement",
  "CONSOLIDATED ACCOUNT STATEMENT FOR THE PERIOD 01-11-2024 TO 30-11-2024",
  "Name: RAVI SAMPLEPERSON (PAN: YYYYY8888Y)",
  "BO ID: 1208160000000003",
  "HOLDING STATEMENT AS ON 30-11-2024",
  "ISIN | Security | Current Bal | Frozen Bal | Pledge Bal | Free Bal | Market Price / Face Value | Value (₹)",
  "INE000A01011 | TESTCO INDUSTRIES LTD-EQ | 25 | 0 | 5 | 20 | 1,234.55 | 30,863.75",
  "INF000A01AB4 | ALPHA TEST NIFTY 50 ETF | 10.000 | 0 | 0 | 10.000 | 250.1234 | 2,501.23",
  "IN0020990011 | GOI SGB 2033 | 4 | 0 | 0 | 4 | 6,000.00 | 24,000.00",
  "Portfolio Value | 57,364.98",
  "MUTUAL FUND UNITS HELD WITH MF/RTA",
  "Scheme Name | ISIN | Folio No. | Closing Bal (Units) | NAV (₹) | Cumulative Amount Invested (₹) | Valuation (₹) | Unrealised Profit/(Loss) (₹)",
  "Gamma Demo Balanced Advantage Fund - Direct Growth | INF222C01CD6 | 5550001 | 500.000 | 40.0000 | 15,000.00 | 20,000.00 | 5,000.00",
);

describe("parseDepository: NSDL", () => {
  const s = parseDepository(NSDL, "nsdl");

  it("is detected as NSDL and reads without reasons", () => {
    expect(detectStatement(NSDL)).toBe("nsdl");
    expect(s.reasons).toEqual([]);
    expect(s.statementDate).toBe("2024-11-30");
    expect(s.investor).toEqual({ name: "ASHA TESTPERSON", panLast4: "999Z" });
  });

  it("keeps one entry per demat account, ids masked to the last four", () => {
    expect(s.accounts.map(({ holdings: _h, ...a }) => a)).toEqual([
      { depository: "NSDL", dpIdLast4: "1234", clientIdLast4: "0001" },
      { depository: "CDSL", dpIdLast4: "1600", clientIdLast4: "0002" },
    ]);
    expect(JSON.stringify(s)).not.toMatch(/IN301234|10000001|ZZZZZ9999Z/);
  });

  it("reads equities past a face value, a wrapped name and a page break", () => {
    const [testco, bank, partco] = s.accounts[0].holdings;
    expect(testco).toEqual({
      isin: "INE000A01011",
      name: "Testco Industries Limited",
      kind: "equity",
      quantity: "50",
      price: "1234.55",
      value: 6_172_750,
    });
    expect(bank.name).toBe("Sample Bank Limited NEW EQUITY SHARES");
    expect(bank.quantity).toBe("120000");
    expect(bank.value).toBe(183_000_000);
    expect(partco.kind).toBe("equity");
    expect(partco.quantity).toBe("3");
  });

  it("reads fund units held in demat and bonds by ISIN", () => {
    const rest = s.accounts[0].holdings.slice(3);
    expect(rest.map((h) => [h.isin, h.kind, h.quantity, h.value])).toEqual([
      ["INF000A01AB4", "mutualFund", "200.000", 5_002_468],
      ["INE222C07015", "bond", "5", 500_000],
      ["IN0020990011", "bond", "100", 1_015_000],
    ]);
    expect(rest[1].name).toBe("Testco Finance 8.50% NCD 2027");
  });

  it("skips transaction rows and reads the second account", () => {
    expect(s.accounts[1].holdings).toHaveLength(1);
    expect(s.accounts[1].holdings[0].quantity).toBe("10");
  });

  it("reads non-demat folios with AMC, folio number and a wrapped scheme", () => {
    expect(s.folios).toEqual([
      {
        amc: "Alpha Test Mutual Fund",
        scheme: "Alpha Test Flexi Cap Fund - Direct Plan - Growth",
        isin: "INF000A01AA3",
        folio: "1234567/89",
        units: "1183.456",
        nav: "130.1234",
        value: 15_399_532,
      },
      {
        amc: "Beta Sample Mutual Fund",
        scheme: "Beta Sample Liquid Fund - Direct Plan - Growth",
        isin: "INF111B01BC5",
        folio: "99887766",
        units: "10.000",
        nav: "1001.5000",
        value: 1_001_500,
      },
    ]);
  });
});

describe("parseDepository: CDSL", () => {
  const s = parseDepository(CDSL, "cdsl");

  it("reads date, investor and the BO ID account", () => {
    expect(detectStatement(CDSL)).toBe("cdsl");
    expect(s.reasons).toEqual([]);
    expect(s.statementDate).toBe("2024-11-30");
    expect(s.investor).toEqual({ name: "RAVI SAMPLEPERSON", panLast4: "888Y" });
    expect(s.accounts).toHaveLength(1);
    expect(s.accounts[0]).toMatchObject({
      depository: "CDSL",
      dpIdLast4: "1600",
      clientIdLast4: "0003",
    });
  });

  it("takes the current balance, not the free balance", () => {
    expect(
      s.accounts[0].holdings.map((h) => [h.kind, h.quantity, h.price, h.value]),
    ).toEqual([
      ["equity", "25", "1234.55", 3_086_375],
      ["mutualFund", "10.000", "250.1234", 250_123],
      ["bond", "4", "6000.00", 2_400_000],
    ]);
  });

  it("reads the MF/RTA folio with the scheme before the ISIN", () => {
    expect(s.folios).toEqual([
      {
        scheme: "Gamma Demo Balanced Advantage Fund - Direct Growth",
        isin: "INF222C01CD6",
        folio: "5550001",
        units: "500.000",
        nav: "40.0000",
        value: 2_000_000,
      },
    ]);
  });
});

describe("parseDepository: problems", () => {
  it("never throws and says why", () => {
    for (const bad of [null, undefined, "x", [null], [{ page: 1 }], [{}]])
      expect(
        parseDepository(bad as unknown as PdfLine[], "nsdl").reasons.length,
      ).toBeGreaterThan(0);
    expect(parseDepository([], "cdsl").reasons).toEqual([
      "No statement date",
      "No holding found",
      "No investor name",
    ]);
  });

  it("gives shape-only reasons for unreadable rows, orphans and bad totals", () => {
    const s = parseDepository(
      pdf(
        "As on 30-11-2024",
        "Name: ASHA TESTPERSON",
        "INE000A01011 | Testco Industries Limited | 10 | 1,234.55 | 12,345.50",
        "DP ID: IN301234 Client ID: 10000001",
        "INE111B01012 | Sample Bank Limited | 7 | 15.25 | 99,999.00",
        "INE222C07015 | Testco Finance NCD | 5 | 1,000.00 | 5,000.00",
        "Total | 6,000.00",
      ),
      "nsdl",
    );
    expect(s.statementDate).toBe("2024-11-30");
    expect(s.reasons).toEqual([
      "Line 3: a holding outside a demat account",
      "Holding on line 5: quantity, price and value can't be read",
      "Line 7: a total doesn't match the rows above it",
    ]);
    expect(s.reasons.join(" ")).not.toMatch(/Testco|Sample|INE|ASHA/);
    expect(s.accounts[0].holdings).toHaveLength(1);
  });

  it("asks for a folio number when the folio row has none", () => {
    const s = parseDepository(
      pdf(
        "As on 30-Nov-2024",
        "Mutual Fund Folios (F)",
        "INF000A01AA3 | Alpha Test Fund | 1.000 | 10.0000 | 10.00",
      ),
      "nsdl",
    );
    expect(s.folios[0].folio).toBe("");
    expect(s.reasons).toContain("Folio 1: no folio number");
  });
});

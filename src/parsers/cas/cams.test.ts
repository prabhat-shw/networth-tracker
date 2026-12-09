// Synthetic statements only: every name, folio, PAN and ISIN below is invented (ADR-0098 §11).
import { describe, expect, it } from "vitest";
import { parseCams } from "./cams";
import { classify, parseTransaction } from "./cams-lines";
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

const HEADER = [
  "Consolidated Account Statement",
  "01-Apr-2024 To 31-Mar-2025",
  "Email Id: test.person@example.invalid",
  "ASHA TESTPERSON",
  "1 Sample Street, Testville 000000",
];
const PAGE_BREAK = [
  "Page 1 of 3",
  "---",
  "Consolidated Account Statement",
  "01-Apr-2024 To 31-Mar-2025",
  "Date | Transaction | Amount | Units | Price | Unit",
  "(INR) | (INR) | Balance",
];

const STATEMENT = pdf(
  ...HEADER,
  "Alpha Test Mutual Fund",
  "Folio No: 1234567 / 89 | PAN: ZZZZZ9999Z | KYC: OK PAN: OK",
  "ASHA TESTPERSON",
  "A1B2-Alpha Test Flexi Cap Fund - Direct Plan - Growth - ISIN: INF000A01AA3(Advisor: DIRECT) Registrar : CAMS",
  "Nominee 1: SAMPLE NOMINEE",
  "Opening Unit Balance: 100.000",
  "05-Apr-2024 | Purchase - via Internet | 10,000.00 | 123.456 | 81.0000 | 223.456",
  "05-Apr-2024 | *** Stamp Duty *** | 0.50",
  ...PAGE_BREAK,
  "10-May-2024 | SIP Purchase - Instalment 3/12 | 1,23,456.78 | 1,000.000 | 123.4568 | 1,223.456",
  "12-Jun-2024 | Redemption | (5,000.00) | (40.000) | 125.0000 | 1,183.456",
  "12-Jun-2024 | *** STT Paid *** | 0.05",
  "Closing Unit Balance: 1,183.456 | NAV on 31-Mar-2025: INR 130.1234 | Total Cost Value: 1,28,456.78 | Market Value on 31-Mar-2025: INR 1,53,999.83",
  "Beta Sample Mutual Fund",
  "Folio No: 99887766 | PAN: ZZZZZ9999Z | KYC: OK PAN: OK",
  "ASHA TESTPERSON",
  "Beta Sample Large and Mid Cap Fund - Regular Plan - Income",
  "Distribution cum Capital Withdrawal - ISIN: INF000B02BB1(Advisor: ARN-0000) Registrar :",
  "KFINTECH",
  "Opening Unit Balance: 50.500",
  "No transactions during the period",
  "Closing Unit Balance: 50.500 | NAV on 31-Mar-2025: INR 20.0000",
  "Total Cost Value: 900.00 | Market Value on 31-Mar-2025: INR 1,010.00",
  "Page 3 of 3",
);

describe("parseCams", () => {
  const s = parseCams(STATEMENT);

  it("reads the period and the investor, keeping only the PAN's last four", () => {
    expect(s.period).toEqual({ from: "2024-04-01", to: "2025-03-31" });
    expect(s.investor).toEqual({ name: "ASHA TESTPERSON", panLast4: "999Z" });
    expect(JSON.stringify(s)).not.toContain("ZZZZZ9999Z");
    expect(s.reasons).toEqual([]);
  });

  it("reads each folio's scheme, ISIN, registrar and closing figures", () => {
    expect(s.folios).toHaveLength(2);
    const [a, b] = s.folios;
    expect(a).toMatchObject({
      amc: "Alpha Test Mutual Fund",
      scheme: "Alpha Test Flexi Cap Fund - Direct Plan - Growth",
      isin: "INF000A01AA3",
      folio: "1234567/89",
      registrar: "CAMS",
      openingUnits: "100.000",
      closingUnits: "1183.456",
      nav: "130.1234",
      navDate: "2025-03-31",
      cost: 12845678,
      value: 15399983,
    });
    expect(b).toMatchObject({
      amc: "Beta Sample Mutual Fund",
      scheme:
        "Beta Sample Large and Mid Cap Fund - Regular Plan - Income Distribution cum Capital Withdrawal",
      isin: "INF000B02BB1",
      folio: "99887766",
      registrar: "KFINTECH",
      openingUnits: "50.500",
      closingUnits: "50.500",
      nav: "20.0000",
      value: 101000,
      cost: 90000,
      transactions: [],
    });
  });

  it("reads transactions across a page break, with signs and types", () => {
    const tx = s.folios[0].transactions;
    expect(tx.map((t) => t.type)).toEqual([
      "purchase",
      "stampDuty",
      "sip",
      "redemption",
      "stt",
    ]);
    expect(tx[0]).toEqual({
      date: "2024-04-05",
      type: "purchase",
      description: "Purchase - via Internet",
      amount: 1000000,
      units: "123.456",
      nav: "81.0000",
      balance: "223.456",
    });
    expect(tx[1]).toMatchObject({
      amount: 50,
      units: null,
      description: "Stamp Duty",
    });
    expect(tx[2]).toMatchObject({
      amount: 12345678,
      units: "1000.000",
      balance: "1223.456",
    });
    expect(tx[3]).toMatchObject({
      date: "2024-06-12",
      amount: -500000,
      units: "-40.000",
    });
  });

  it("flags a closing balance that disagrees with the last row", () => {
    const lines = STATEMENT.map((l) => ({
      ...l,
      cells: l.cells.map((c) =>
        c.text === "1,183.456" ? { ...c, text: "1,183.457" } : c,
      ),
    }));
    expect(parseCams(lines).reasons).toEqual([
      "Scheme 1: closing units differ from the last balance",
    ]);
  });

  it("reports a truncated statement by shape only", () => {
    const cut = parseCams(STATEMENT.slice(0, 15));
    expect(cut.folios).toHaveLength(1);
    expect(cut.reasons).toEqual(["Scheme 1: no closing balance"]);
    const text = cut.reasons.join(" ");
    for (const secret of ["1234567", "ASHA", "INF000A01AA3", "Alpha"])
      expect(text).not.toContain(secret);
  });

  it("reports a missing ISIN and odd transaction rows", () => {
    const r = parseCams(
      pdf(
        ...HEADER,
        "Folio No: 42",
        "SAMPLE HOLDER",
        "C3D4-Gamma Fund - ISIN: unknown Registrar : CAMS",
        "Opening Unit Balance: 0.000",
        "31-Feb-2024 | Purchase | 1.00 | 1.000 | 1.0000 | 1.000",
        "01-Mar-2024 | Purchase | 1.00 | 1.000 | 1.000",
        "01-Mar-2024 | *** Address Updated ***",
        "Closing Unit Balance: 0.000 | NAV on 31-Mar-2025: INR 1.0000 | Market Value on 31-Mar-2025: INR 0.00",
      ),
    );
    expect(r.folios[0]).toMatchObject({
      scheme: "Gamma Fund",
      isin: null,
      transactions: [],
    });
    expect(r.reasons).toEqual([
      "Scheme 1: no ISIN",
      "Scheme 1: a transaction date is not a real date",
      "Scheme 1: a transaction has 3 figures",
    ]);
  });

  it("never throws on garbage", () => {
    const junk = [
      [],
      [{ page: 1, y: 0, cells: [] }],
      [{ page: 1, y: 0 }],
      [null],
      "not lines",
      pdf("hello", "Closing Unit Balance: x", "Opening Unit Balance: 1.000"),
    ] as unknown as PdfLine[][];
    for (const lines of junk) {
      const r = parseCams(lines);
      expect(r.folios).toEqual([]);
      expect(r.reasons).toContain("No scheme found");
    }
  });
});

describe("parseTransaction", () => {
  it("reads signs, minus and Indian grouping", () => {
    const r = parseTransaction(
      "01-Apr-2024 Redemption -1,00,000.00 -10.12345678 9,881.5000 0.000",
    );
    expect(r).toMatchObject({
      kind: "tx",
      tx: {
        amount: -10000000,
        units: "-10.12345678",
        nav: "9881.5000",
        balance: "0.000",
      },
    });
    expect(parseTransaction("Not a row 1.00")).toBeNull();
    expect(parseTransaction("01-Apr-2024 Purchase (1.00")).toMatchObject({
      kind: "note",
    });
  });
});

describe("classify", () => {
  it("follows the ADR-0100 rules", () => {
    const cases: [string, string | null, string][] = [
      ["Purchase", "1", "purchase"],
      ["New Fund Offer", "1", "purchase"],
      ["Systematic Investment Purchase", "1", "sip"],
      ["SIP Purchase Instalment 4", "1", "sip"],
      ["Switch-In - From Sample Liquid Fund", "1", "switchIn"],
      ["Switch Over Out", "-1", "switchOut"],
      ["Lateral Shift Out", "-1", "switchOut"],
      ["Switch - To Sample Fund", "-1", "switchOut"],
      ["STP", "-1", "switchOut"],
      ["Redemption", "-1", "redemption"],
      ["Systematic Withdrawal", "-1", "redemption"],
      ["IDCW Reinvestment", "1", "dividendReinvest"],
      ["IDCW Paid", null, "dividendPayout"],
      ["Dividend Payout", null, "dividendPayout"],
      ["Stamp Duty", null, "stampDuty"],
      ["STT Paid", null, "stt"],
      ["Purchase Reversal", "-1", "other"],
      ["TDS on IDCW", null, "other"],
      ["Consolidation", "1", "other"],
    ];
    for (const [d, units, type] of cases)
      expect(classify(d, units), d).toBe(type);
  });
});

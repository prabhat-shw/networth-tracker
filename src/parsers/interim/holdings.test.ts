import { describe, expect, it } from "vitest";
import { readXlsx, type Workbook } from "../xlsx";
import { makeZip } from "../zip-fixture";
import { type HoldingRow, InterimError, readHoldings } from "./holdings";

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const R =
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/** The synthetic template's Holdings header (2026-11-01 layout), calculated columns last. */
const HEADER = [
  "Name",
  "Type",
  "Current value ₹",
  "As of",
  "Owners",
  "Units",
  "Source",
  "Code",
  "Interest %",
  "Start date",
  "Maturity date",
  "Currency",
  "Balance in currency",
  "Weight (g)",
  "Who",
  "Goal",
  "Notes",
  "Side",
  "Bucket",
  "Check",
];

type Row = Partial<Record<(typeof HEADER)[number], string>>;
const line = (r: Row) => HEADER.map((h) => r[h] ?? "");

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Numbers go in as number cells (as Excel stores them), the rest as inline strings. */
const cell = (v: string) =>
  v === ""
    ? "<c/>"
    : /^-?\d+(\.\d+)?(E[-+]\d+)?$/.test(v)
      ? `<c><v>${v}</v></c>`
      : `<c t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
const sheetXml = (rows: string[][]) =>
  `<worksheet ${NS}><sheetData>${rows
    .map((r) => `<row>${r.map(cell).join("")}</row>`)
    .join("")}</sheetData></worksheet>`;

/** A synthetic template workbook: a title row, the header, then `rows`. */
async function template(
  rows: string[][],
  lists: string[][] = [["Type", "Side", "Bucket", "Priced", "App key"]],
  holdingsName = "Holdings",
): Promise<Workbook> {
  const tabs = [
    [holdingsName, [["Household net worth"], HEADER, ...rows]],
    ["Monthly totals", [["Date", "Assets ₹", "Liabilities ₹", "Net worth ₹"]]],
    ["Lists", lists],
  ] as const;
  const sheets = tabs.map(
    ([name], i) =>
      `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
  );
  const rels = tabs.map(
    (_, i) =>
      `<Relationship Id="rId${i + 1}" Type="…/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
  );
  const zip = await makeZip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    {
      name: "xl/workbook.xml",
      data: `<workbook ${NS} ${R}><sheets>${sheets.join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
    },
    ...tabs.map(([, grid], i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: sheetXml(grid.map((r) => [...r])),
      deflate: true,
    })),
  ]);
  return readXlsx(zip);
}

const TODAY = "2026-12-06";
const read = async (...rows: Row[]) =>
  readHoldings(await template(rows.map(line)), { today: TODAY });
const draftOf = (r: HoldingRow) => {
  if (r.status !== "draft") throw new Error(r.reasons.join("; "));
  return r.draft;
};

describe("readHoldings on the synthetic template", () => {
  it("skips the EXAMPLE rows and blank rows, and numbers rows as in the sheet", async () => {
    const rows = await read(
      {
        Name: "EXAMPLE — HDFC savings",
        Type: "Bank account",
        "Current value ₹": "1000",
      },
      { Name: "EXAMPLE - Home loan", Type: "Loan", "Current value ₹": "5" },
      {},
      {
        Name: "SBI savings",
        Type: "Bank account",
        "Current value ₹": "125000.5",
      },
    );
    expect(rows.map((r) => [r.row, r.status])).toEqual([
      [3, "skipped"],
      [4, "skipped"],
      [6, "draft"],
    ]);
    expect(draftOf(rows[2])).toEqual({
      type: "asset",
      kind: "bankAccount",
      name: "SBI savings",
      value: 12_500_050,
      asOf: TODAY,
      owners: [{ name: "Me", shareBps: 10_000 }],
      fields: { accountType: "savings" },
      defaulted: ["accountType"],
      missing: [],
      ignored: [],
    });
  });

  it("maps a priced holding: units, source + code, owners, goal and notes", async () => {
    const [row] = await read({
      Name: "Parag Parikh Flexi Cap",
      Type: "mutual FUND",
      "Current value ₹": "1.5E+6",
      "As of": "46112",
      Owners: "Me 50; Asha 50",
      Units: "1234.5670000000001",
      Source: "AMFI",
      Code: "122639",
      "Interest %": "7",
      Goal: "Retirement",
      Notes: "SIP on the 5th",
      Side: "Asset",
      Check: "OK",
    });
    expect(draftOf(row)).toMatchObject({
      kind: "mutualFund",
      value: 150_000_000,
      asOf: "2026-03-31",
      owners: [
        { name: "Me", shareBps: 5000 },
        { name: "Asha", shareBps: 5000 },
      ],
      goal: "Retirement",
      notes: "SIP on the 5th",
      fields: {
        quantity: "1234.567",
        instrument: { source: "amfi", code: "122639" },
        plan: "direct",
      },
      defaulted: ["plan"],
      missing: [],
      ignored: ["Interest %"],
    });
  });

  it("fills kind-specific columns and leaves required gaps for review", async () => {
    const rows = await read(
      {
        Name: "SBI FD",
        Type: "Fixed deposit",
        "Current value ₹": "200000",
        "Interest %": "7.1",
        "Start date": "01/04/2025",
        "Maturity date": "2027-04-01",
      },
      {
        Name: "Home loan",
        Type: "Loan",
        "Current value ₹": "4500000",
        "Interest %": "8.5",
      },
      {
        Name: "Wise USD",
        Type: "Foreign bank account",
        "Current value ₹": "84000",
        Currency: "usd",
        "Balance in currency": "1000.5",
      },
      {
        Name: "Bangles",
        Type: "Gold / silver",
        "Current value ₹": "300000",
        "Weight (g)": "42.5",
      },
      {
        Name: "To Ravi",
        Type: "Money lent",
        "Current value ₹": "50000",
        Who: "Ravi",
        "Maturity date": "31-12-2026",
      },
      {
        Name: "LIC",
        Type: "Life insurance policy",
        "Current value ₹": "100000",
      },
      {
        Name: "Infy",
        Type: "Indian stocks",
        "Current value ₹": "160000",
        Units: "100",
        Code: "INFY",
      },
    );
    const [fd, loan, wise, gold, lent, lic, infy] = rows.map(draftOf);
    expect(fd.fields).toEqual({
      interestBps: 710,
      startDate: "2025-04-01",
      maturityDate: "2027-04-01",
      issuer: "bank",
      payout: "cumulative",
      taxSaver: false,
      autoRenew: false,
    });
    expect(fd.defaulted).toEqual(["issuer", "payout"]);
    expect(loan).toMatchObject({
      type: "liability",
      value: 450_000_000,
      fields: { interestBps: 850, loanType: "home" },
    });
    expect(wise.fields).toEqual({ currency: "USD", balanceMinor: 100_050 });
    expect(gold.fields).toMatchObject({ weightMg: 42_500 });
    expect(lent.fields).toEqual({
      counterparty: "Ravi",
      expectedBy: "2026-12-31",
    });
    expect(lic.missing).toEqual(["sumAssured"]);
    expect(infy.fields.instrument).toEqual({ source: "nse", code: "INFY" });
    expect(infy.defaulted).toEqual(["instrument"]);
  });

  it("asks for units and a code on a priced holding without them", async () => {
    const [row] = await read({
      Name: "BTC",
      Type: "Crypto",
      "Current value ₹": "90000",
    });
    expect(draftOf(row).missing).toEqual(["quantity", "instrument"]);
  });

  it("gives every row that doesn't map its reasons", async () => {
    const rows = await read(
      { Name: "Mystery", Type: "Racehorse", "Current value ₹": "10" },
      { Name: "No value", Type: "Cash in hand" },
      { Type: "Cash in hand", "Current value ₹": "10" },
      { Name: "Card", Type: "Credit card", "Current value ₹": "-5000" },
      {
        Name: "Joint",
        Type: "Cash in hand",
        "Current value ₹": "10",
        Owners: "Me 60; Asha 30",
      },
      {
        Name: "Odd",
        Type: "Fixed deposit",
        "Current value ₹": "abc",
        "As of": "yesterday",
        "Interest %": "lots",
      },
      {
        Name: "Stock",
        Type: "Indian stocks",
        "Current value ₹": "1",
        Source: "AMFI",
        Code: "X",
      },
    );
    expect(rows.every((r) => r.status === "unmapped")).toBe(true);
    expect(rows.map((r) => (r.status === "draft" ? [] : r.reasons))).toEqual([
      ['Unknown type "Racehorse"'],
      ["No current value"],
      ["No name"],
      ["Current value is negative: enter a loan or card as the amount owed"],
      ["Owners: shares add up to 90%, not 100%"],
      [
        'Current value: can\'t read "abc"',
        'As of: can\'t read "yesterday"',
        'Interest %: can\'t read "lots"',
      ],
      ['Source: "AMFI" isn\'t a price source for this type'],
    ]);
  });

  it("accepts the app key as the type, and a moved column", async () => {
    const wb = await template([["cash", "", "Petty cash", "2500"]]);
    wb.sheets[0].rows[1] = ["Type", "", "Name", "Current value ₹"];
    expect(draftOf(readHoldings(wb, { today: TODAY })[0])).toMatchObject({
      kind: "cash",
      name: "Petty cash",
      value: 250_000,
    });
  });
});

describe("readHoldings refuses a workbook that isn't the template", () => {
  it("without a Holdings tab or its header", async () => {
    await expect(
      template([], undefined, "Sheet1").then((wb) =>
        readHoldings(wb, { today: TODAY }),
      ),
    ).rejects.toThrow("no Holdings tab");
    const wb = await template([]);
    wb.sheets[0].rows = [["Name", "Type", "Value"]];
    expect(() => readHoldings(wb, { today: TODAY })).toThrow(InterimError);
  });

  it("from another template version", async () => {
    const lists = (v: string) => [["Template version", "", v]];
    const ok = await template([], lists("1"));
    expect(readHoldings(ok, { today: TODAY })).toEqual([]);
    const newer = await template([], lists("2"));
    expect(() => readHoldings(newer, { today: TODAY })).toThrow(
      "This is template version 2; the importer reads version 1.",
    );
  });
});

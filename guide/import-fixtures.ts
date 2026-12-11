// Synthetic statements for the import shots (#270, ADR-0098 §11): an invented investor, PAN,
// folios, ISINs and narrations. Never a real statement, even redacted: the repo is public.
import type { FixtureText } from "@/parsers/pdf/pdf-fixture";

/** `|` splits a line into cells; lines run down the page from the top. */
function page(...rows: string[]): FixtureText[] {
  return rows.flatMap((row, i) =>
    row.split("|").map((text, k) => ({
      x: 40 + k * 90,
      y: 760 - i * 14,
      text: text.trim(),
    })),
  );
}

/** A CAMS + KFintech CAS: one fund held from its first purchase, one from before the period. */
export const CAS = page(
  "Consolidated Account Statement",
  "01-Jan-2025 To 30-Nov-2026",
  "Email Id: asha.guide@example.invalid",
  "ASHA GUIDEPERSON",
  "1 Sample Street, Testville 000000",
  "Guide Mutual Fund",
  "Folio No: 1234567 / 89 | PAN: ZZZZZ9999Z | KYC: OK PAN: OK",
  "ASHA GUIDEPERSON",
  "G1-Guide Flexi Cap Fund - Direct Plan - Growth - ISIN: INF000G01011 Registrar : CAMS",
  "Opening Unit Balance: 0.000",
  "10-Jan-2025 | Purchase | 50,000.00 | 500.000 | 100.0000 | 500.000",
  "10-Jun-2025 | SIP Purchase - Instalment 1/12 | 12,000.00 | 100.000 | 120.0000 | 600.000",
  "Closing Unit Balance: 600.000 | NAV on 28-Nov-2026: INR 135.0000 | Total Cost Value: 62,000.00 | Market Value on 28-Nov-2026: INR 81,000.00",
  "Sample Mutual Fund",
  "Folio No: 99887766 | PAN: ZZZZZ9999Z | KYC: OK PAN: OK",
  "ASHA GUIDEPERSON",
  "Sample Liquid Fund - Regular Plan - Growth - ISIN: INF000G02029 Registrar : KFINTECH",
  "Opening Unit Balance: 40.000",
  "No transactions during the period",
  "Closing Unit Balance: 40.000 | NAV on 28-Nov-2026: INR 2,500.0000 | Total Cost Value: 90,000.00 | Market Value on 28-Nov-2026: INR 1,00,000.00",
);
/** A CAS opens with the investor's PAN in capitals; this one is invented. */
export const CAS_PASSWORD = "ZZZZZ9999Z";

/** DD/MM/YYYY in local time, `days` before today (the app dates "today" locally too). */
const ddmm = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
};

/**
 * A generic bank export: a preamble line, then Date / Narration / Debit / Credit / Balance.
 * It ends today, so its closing balance is as new as an account added today.
 */
export const bankCsv = () =>
  [
    "Statement of account (sample),,,,",
    "Date,Narration,Debit,Credit,Balance",
    `${ddmm(20)},Opening balance,,,"1,40,000.00"`,
    `${ddmm(18)},SALARY GUIDE EMPLOYER LTD,,"85,000.00","2,25,000.00"`,
    `${ddmm(15)},RENT TRANSFER,"30,000.00",,"1,95,000.00"`,
    `${ddmm(9)},SIP GUIDE FLEXI CAP,"12,000.00",,"1,83,000.00"`,
    `${ddmm(4)},GROCERIES SAMPLE MART,"4,250.50",,"1,78,749.50"`,
    `${ddmm(0)},INTEREST CREDIT,,"312.00","1,79,061.50"`,
  ].join("\r\n");

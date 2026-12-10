/** Synthetic CAS statements for the draft tests (ADR-0098 §11: nothing real). */
import type { Universes } from "@/domain/prices/universe";
import type { CamsStatement, CasFolio, CasTransaction } from "./cams";
import type { DepositoryStatement } from "./depository-head";

// Synthetic only: no real fund, folio, ISIN or investor (ADR-0098 §11).
export const ISIN_A = "INF000A01011";
export const ISIN_B = "INF000B01012";
export const SHARE = "INE000A01013";
export const universes = {
  amfi: { isins: { [ISIN_A]: "900001" } },
  nse: { isins: { [SHARE]: "TESTCO" } },
  bse: { isins: { INE000B01014: "500001" } },
} as unknown as Universes;

export const tx = (
  date: string,
  type: CasTransaction["type"],
  units: string | null,
  amount: number | null,
): CasTransaction => ({
  date,
  type,
  description: type,
  amount,
  units,
  nav: null,
  balance: null,
});

/** Hand FIFO: buy 10 @ ₹100, buy 10 @ ₹120, sell 5 → lots 5 (₹500) + 10 (₹1,200). */
export const folio = (over: Partial<CasFolio> = {}): CasFolio => ({
  amc: "Example Mutual Fund",
  scheme: "Example Flexi Cap Fund - Direct Plan - Growth",
  isin: ISIN_A,
  folio: "1234567 / 89",
  registrar: "CAMS",
  openingUnits: "0",
  closingUnits: "15",
  nav: "130",
  navDate: "2026-11-28",
  value: 1950_00,
  cost: 1700_00,
  transactions: [
    tx("2025-01-10", "purchase", "10", 1000_00),
    tx("2025-01-10", "stampDuty", null, 5),
    tx("2025-06-10", "sip", "10", 1200_00),
    tx("2026-02-10", "redemption", "-5", -650_00),
  ],
  ...over,
});
export const cams = (folios: CasFolio[]): CamsStatement => ({
  period: { from: "2025-01-01", to: "2026-11-30" },
  investor: { name: "Test Investor", panLast4: "123Z" },
  folios,
  reasons: [],
});

export const depository = (): DepositoryStatement => ({
  statementDate: "2026-11-30",
  investor: { name: "Test Investor" },
  accounts: [
    {
      depository: "NSDL",
      dpIdLast4: "0001",
      clientIdLast4: "0002",
      holdings: [
        {
          isin: SHARE,
          name: "TESTCO LTD",
          kind: "equity",
          quantity: "10",
          value: 2000_00,
        },
        {
          isin: "IN0020000001",
          name: "SGB 2030 SERIES I",
          kind: "bond",
          quantity: "2",
          value: 14000_00,
        },
        {
          isin: "INE000C01999",
          name: "WARRANT",
          kind: "other",
          quantity: "1",
          value: 1_00,
        },
      ],
    },
    {
      depository: "CDSL",
      dpIdLast4: "0003",
      clientIdLast4: "0004",
      holdings: [
        {
          isin: SHARE,
          name: "TESTCO LTD",
          kind: "equity",
          quantity: "5",
          value: 1000_00,
        },
        {
          isin: ISIN_A,
          name: "EXAMPLE ETF",
          kind: "mutualFund",
          quantity: "3",
          value: 300_00,
        },
      ],
    },
  ],
  folios: [
    {
      scheme: "Example Fund Regular Growth",
      isin: ISIN_A,
      folio: "77 / 1",
      units: "4",
      value: 400_00,
    },
  ],
  reasons: [],
});

/**
 * Which consolidated account statement a PDF is, from the header phrases on its first page
 * (ADR-0098 §4, ADR-0100). An unknown statement is refused by the import, so an ambiguous
 * one is `unknown` rather than a guess.
 */
import { lineText, type PdfLine } from "./lines";

export type StatementFormat = "cams" | "nsdl" | "cdsl" | "unknown";

/** Only the top of the first page is read: later pages quote other formats' names. */
const HEADER_LINES = 60;

const NSDL =
  /\bNSDL\s+Consolidated\s+Account\s+Statement\b|National\s+Securities\s+Depository/i;
const CDSL =
  /\bCDSL\s+Consolidated\s+Account\s+Statement\b|Central\s+Depository\s+Services/i;
const CAS = /Consolidated\s+Account\s+Statement/i;
const RTA =
  /\bCAMS\b|Computer\s+Age\s+Management|\bKFin\s*Tech(?:nologies)?\b|\bKFINTECH\b|\bKarvy\b/i;

export function detectStatement(lines: readonly PdfLine[]): StatementFormat {
  if (!Array.isArray(lines) || lines.length === 0) return "unknown";
  const first = lines[0]?.page;
  const head = lines
    .filter((l) => l?.page === first)
    .slice(0, HEADER_LINES)
    .map(lineText);
  // A depository's own name is the most specific phrase; the first one named wins.
  for (const text of head) {
    const nsdl = NSDL.test(text);
    const cdsl = CDSL.test(text);
    if (nsdl && cdsl) return "unknown";
    if (nsdl) return "nsdl";
    if (cdsl) return "cdsl";
  }
  const all = head.join("\n");
  return CAS.test(all) && RTA.test(all) ? "cams" : "unknown";
}

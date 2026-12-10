/**
 * The PDF text contract (ADR-0098 §2): the line types come from the reader (`@/parsers/pdf`,
 * #256). `lineText` stays here because the CAS parsers want more than the reader's join:
 * whitespace collapsed and a malformed line (no cells, non-string text) read as empty.
 */
export type { PdfCell, PdfLine } from "@/parsers/pdf/lines";

import type { PdfLine } from "@/parsers/pdf/lines";

/** The line's cells joined with a space, whitespace collapsed and trimmed. */
export function lineText(line: PdfLine): string {
  const cells = Array.isArray(line?.cells) ? line.cells : [];
  return cells
    .map((c) => (typeof c?.text === "string" ? c.text : ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

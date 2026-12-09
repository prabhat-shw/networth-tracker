/**
 * The PDF text contract (ADR-0098 §2): `readPdf` (#256) returns lines of text cells grouped
 * by baseline and sorted by x, in reading order. Defined here so the CAS parsers (#257) do
 * not wait on the reader; once `@/parsers/pdf` exists this file is replaced by an import of
 * its `PdfLine` and `lineText`.
 */

export type PdfCell = { x: number; text: string };

export type PdfLine = { page: number; y: number; cells: PdfCell[] };

/**
 * The line's cells joined with a space, whitespace collapsed and trimmed. Tolerates a
 * malformed line (no cells, non-string text) by reading it as empty.
 */
export function lineText(line: PdfLine): string {
  const cells = Array.isArray(line?.cells) ? line.cells : [];
  return cells
    .map((c) => (typeof c?.text === "string" ? c.text : ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

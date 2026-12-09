/**
 * Groups a PDF's positioned text into lines (ADR-0098 §2, ADR-0099). Pure: no pdf.js here,
 * so statement parsers and their tests work on `PdfLine[]` alone. Coordinates are PDF
 * points with `y` measured down from the top of the page, so lines read top to bottom.
 */

export interface PdfCell {
  /** Left edge, in points from the page's left side. */
  x: number;
  text: string;
}

export interface PdfLine {
  /** 1-based page number. */
  page: number;
  /** Baseline, in points down from the page's top (the line's first item). */
  y: number;
  /** Left to right; never empty, never a blank cell. */
  cells: PdfCell[];
}

/** One run of text as the PDF placed it. */
export interface PlacedText {
  page: number;
  x: number;
  y: number;
  text: string;
}

/** Baselines this close (in points) are one line: sub/superscripts and rounding drift. */
export const BASELINE_TOLERANCE = 2;

/**
 * Lines in reading order: by page, then top to bottom, cells left to right. Items whose
 * baselines are within `tolerance` of a line's first item join it. Blank or unplaced
 * items are dropped, and cell text is trimmed.
 */
export function groupLines(
  items: readonly PlacedText[],
  tolerance = BASELINE_TOLERANCE,
): PdfLine[] {
  const placed = items
    .map((i) => ({ ...i, text: i.text.trim() }))
    .filter(
      (i) =>
        i.text !== "" &&
        Number.isFinite(i.x) &&
        Number.isFinite(i.y) &&
        Number.isInteger(i.page),
    )
    .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  const lines: PdfLine[] = [];
  let line: PdfLine | undefined;
  for (const { page, x, y, text } of placed) {
    if (!line || line.page !== page || y - line.y > tolerance) {
      line = { page, y, cells: [] };
      lines.push(line);
    }
    line.cells.push({ x, text });
  }
  for (const l of lines) l.cells.sort((a, b) => a.x - b.x);
  return lines;
}

/** The line's cells joined by single spaces, left to right. */
export function lineText(line: PdfLine): string {
  return line.cells.map((c) => c.text).join(" ");
}

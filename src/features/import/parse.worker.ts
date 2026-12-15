/**
 * Parses a picked file off the main thread (ADR-0092, ADR-0107). It gets the file's bytes,
 * its format by extension, today's date and, for a protected PDF, the password; it answers
 * with what it read or a plain error. A PDF is routed by `detectStatement` and an unknown
 * one is refused; a CSV, or a workbook that isn't the interim template, comes back as its
 * rows for the column mapping (#263). It never fetches, logs or stores anything: the bytes and the password
 * live only in this one-shot worker.
 */
import "@/lib/zod-jitless"; // first: before any schema module (ADR-0122)
import { parseCams } from "@/parsers/cas/cams";
import { parseDepository } from "@/parsers/cas/depository";
import { detectStatement } from "@/parsers/cas/detect";
import { CsvError, readCsv } from "@/parsers/csv";
import {
  hasHoldingsTab,
  InterimError,
  readHoldings,
} from "@/parsers/interim/holdings";
import { PdfError, readPdf } from "@/parsers/pdf/read";
import { readXlsx, XlsxError } from "@/parsers/xlsx";
import { ZipError } from "@/parsers/zip";
import type { ParseReply, ParseRequest } from "./read-file";
import type { Parsed } from "./statement";

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<ParseRequest>) => void) | null;
  postMessage(reply: ParseReply): void;
};

const UNKNOWN_PDF =
  "This PDF isn't a statement the app can read. Use a CAS from CAMS, KFintech, NSDL or CDSL.";

const FALLBACK: Record<ParseRequest["format"], string> = {
  xlsx: "This file couldn't be read. Save it as .xlsx and try again.",
  pdf: "This PDF couldn't be read.",
  csv: "This CSV couldn't be read.",
};

class Refused extends Error {}

async function parse({
  bytes,
  format,
  today,
  password,
}: ParseRequest): Promise<Parsed> {
  const data = new Uint8Array(bytes);
  if (format === "xlsx") {
    const wb = await readXlsx(data);
    if (hasHoldingsTab(wb))
      return { kind: "holdings", rows: readHoldings(wb, { today }) };
    // Another workbook (a broker export): its first sheet with rows, for the mapping step.
    const sheet = wb.sheets.find((s) => s.rows.some((r) => r.some(Boolean)));
    if (!sheet) throw new Refused("This workbook has no rows to import.");
    return { kind: "table", rows: sheet.rows };
  }
  if (format === "csv") return { kind: "table", rows: readCsv(data).rows };
  const lines = await readPdf(data, password || undefined);
  const kind = detectStatement(lines);
  if (kind === "cams") return { kind, statement: parseCams(lines) };
  if (kind === "nsdl" || kind === "cdsl")
    return { kind: "depository", statement: parseDepository(lines, kind) };
  throw new Refused(UNKNOWN_PDF);
}

scope.onmessage = async ({ data }) => {
  try {
    scope.postMessage({ ok: true, parsed: await parse(data) });
  } catch (e) {
    // The readers' messages describe the file's shape, never its values or the password.
    if (
      e instanceof PdfError &&
      (e.code === "needs-password" || e.code === "wrong-password")
    ) {
      scope.postMessage({ ok: false, error: e.message, password: e.code });
      return;
    }
    const known =
      e instanceof Refused ||
      e instanceof PdfError ||
      e instanceof CsvError ||
      e instanceof ZipError ||
      e instanceof XlsxError ||
      e instanceof InterimError;
    scope.postMessage({
      ok: false,
      error: known ? e.message : FALLBACK[data.format],
    });
  }
};

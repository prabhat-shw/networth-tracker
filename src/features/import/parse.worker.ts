/**
 * Parses an interim spreadsheet off the main thread (ADR-0092). It gets the file's bytes
 * and today's date, and answers with the rows or a plain error message. It never fetches,
 * logs or stores anything: the bytes and rows live only in this worker and the page.
 */
import { InterimError, readHoldings } from "@/parsers/interim/holdings";
import { readXlsx, XlsxError } from "@/parsers/xlsx";
import { ZipError } from "@/parsers/zip";
import type { ParseReply, ParseRequest } from "./read-file";

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<ParseRequest>) => void) | null;
  postMessage(reply: ParseReply): void;
};

scope.onmessage = async ({ data }) => {
  try {
    const workbook = await readXlsx(new Uint8Array(data.bytes));
    scope.postMessage({
      ok: true,
      rows: readHoldings(workbook, { today: data.today }),
    });
  } catch (e) {
    // The parsers' messages describe the file's shape, never its values.
    const known =
      e instanceof ZipError ||
      e instanceof XlsxError ||
      e instanceof InterimError;
    scope.postMessage({
      ok: false,
      error: known
        ? e.message
        : "This file couldn't be read. Save it as .xlsx and try again.",
    });
  }
};

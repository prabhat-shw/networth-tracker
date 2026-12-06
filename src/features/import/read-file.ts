/**
 * Reads a picked spreadsheet on this device (ADR-0092): the bytes go to a fresh Web Worker
 * and nowhere else — no upload, no request, nothing in a URL or a log. The worker is ended
 * after one answer, or after `timeoutMs` so a hostile file can't hang the page.
 */
import type { HoldingRow } from "@/parsers/interim/holdings";

export interface ParseRequest {
  bytes: ArrayBuffer;
  today: string;
}

export type ParseReply =
  | { ok: true; rows: HoldingRow[] }
  | { ok: false; error: string };

/** Larger than any household's template; the zip reader caps what it inflates anyway. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

export class ImportFileError extends Error {
  override name = "ImportFileError";
}

export async function readImportFile(
  file: File,
  today: string,
  timeoutMs = TIMEOUT_MS,
): Promise<HoldingRow[]> {
  if (!/\.xlsx$/i.test(file.name))
    throw new ImportFileError(
      "Pick an .xlsx file (in Excel or Sheets: save or download as .xlsx).",
    );
  if (file.size > MAX_FILE_BYTES)
    throw new ImportFileError("This file is too large to be the template.");
  const bytes = await file.arrayBuffer();
  const worker = new Worker(new URL("./parse.worker.ts", import.meta.url), {
    type: "module",
  });
  try {
    const reply = await new Promise<ParseReply>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new ImportFileError("Reading the file took too long.")),
        timeoutMs,
      );
      worker.onmessage = (e: MessageEvent<ParseReply>) => {
        clearTimeout(timer);
        resolve(e.data);
      };
      worker.onerror = () => {
        clearTimeout(timer);
        reject(new ImportFileError("This file couldn't be read."));
      };
      worker.postMessage({ bytes, today } satisfies ParseRequest, [bytes]);
    });
    if (!reply.ok) throw new ImportFileError(reply.error);
    return reply.rows;
  } finally {
    worker.terminate();
  }
}

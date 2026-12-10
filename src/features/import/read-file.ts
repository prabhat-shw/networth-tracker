/**
 * Reads a picked file on this device (ADR-0092, ADR-0107): the bytes go to a fresh Web
 * Worker and nowhere else — no upload, no request, nothing in a URL or a log. The worker is
 * ended after one answer, or after `timeoutMs` so a hostile file can't hang the page. A PDF
 * password is passed straight to that worker and never kept here.
 */
import { type FileFormat, formatOf, type Parsed } from "./statement";

export interface ParseRequest {
  bytes: ArrayBuffer;
  format: FileFormat;
  today: string;
  password?: string;
}

export type PasswordProblem = "needs-password" | "wrong-password";

export type ParseReply =
  | { ok: true; parsed: Parsed }
  | { ok: false; error: string; password?: PasswordProblem };

/** Larger than any statement or template; each reader caps what it expands anyway. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

export class ImportFileError extends Error {
  override name = "ImportFileError";
  constructor(
    message: string,
    /** Set when a PDF needs a (different) password: the page asks for one. */
    readonly password?: PasswordProblem,
  ) {
    super(message);
  }
}

export async function readImportFile(
  file: File,
  today: string,
  password?: string,
  timeoutMs = TIMEOUT_MS,
): Promise<Parsed> {
  const format = formatOf(file.name);
  if (!format)
    throw new ImportFileError(
      "Pick a CAS statement (.pdf), a .csv export or the .xlsx spreadsheet.",
    );
  if (file.size > MAX_FILE_BYTES)
    throw new ImportFileError("This file is too large to import (over 20 MB).");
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
      worker.postMessage(
        { bytes, format, today, password } satisfies ParseRequest,
        [bytes],
      );
    });
    if (!reply.ok) throw new ImportFileError(reply.error, reply.password);
    return reply.parsed;
  } finally {
    worker.terminate();
  }
}

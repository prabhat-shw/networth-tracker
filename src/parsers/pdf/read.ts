/**
 * Reads a PDF's text on-device with pdf.js (ADR-0098 §1–3, ADR-0099). This is the only
 * file that imports pdf.js. It runs pdf.js in the calling thread (meant to be the one-shot
 * parse worker), extracts text only and makes no request: no worker script, no cMaps, no
 * standard fonts, no wasm, no font faces, nothing rendered.
 */
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { groupLines, type PdfLine, type PlacedText } from "./lines";

export type { PdfCell, PdfLine } from "./lines";
export { lineText } from "./lines";

/** Bigger than any statement; pdf.js holds the whole file in memory. */
export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_PDF_PAGES = 300;

export type PdfErrorCode =
  | "needs-password"
  | "wrong-password"
  | "too-large"
  | "unreadable";

/** Messages describe the file's shape only: never its text, and never the password. */
const MESSAGES: Record<PdfErrorCode, string> = {
  "needs-password": "This PDF is protected. Enter its password.",
  "wrong-password": "That password doesn't open this PDF.",
  "too-large": `This PDF is too large (over 20 MB or ${MAX_PDF_PAGES} pages).`,
  unreadable: "This PDF couldn't be read.",
};

export class PdfError extends Error {
  override name = "PdfError";
  constructor(readonly code: PdfErrorCode) {
    super(MESSAGES[code]);
  }
}

/** pdf.js's `PasswordResponses`, matched by value so no error object is kept. */
const NEED_PASSWORD = 1;
const INCORRECT_PASSWORD = 2;

let engine: Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | null =
  null;

/**
 * Loads pdf.js with its "worker" in this thread. Importing pdf.js's worker module sets
 * `globalThis.pdfjsWorker`, which pdf.js then uses in-thread instead of fetching a worker
 * script. In a Web Worker that module also attaches itself to `self` and posts a "ready"
 * message to the page, so `postMessage` is muted while it loads (ADR-0099).
 */
function loadEngine() {
  engine ??= (async () => {
    const scope = globalThis as { window?: unknown; postMessage?: unknown };
    const inWorker =
      typeof scope.window === "undefined" &&
      typeof scope.postMessage === "function";
    const post = scope.postMessage;
    if (inWorker) scope.postMessage = () => {};
    try {
      // @ts-expect-error pdf.js ships no types for its worker module.
      await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    } finally {
      if (inWorker) {
        delete scope.postMessage;
        if (scope.postMessage !== post) scope.postMessage = post;
      }
    }
    return import("pdfjs-dist/legacy/build/pdf.mjs");
  })();
  return engine;
}

/**
 * The PDF's text as lines, page by page (see `groupLines`). `password` opens an encrypted
 * file; it is used once and never kept. Throws `PdfError` only.
 */
export async function readPdf(
  bytes: Uint8Array,
  password?: string,
): Promise<PdfLine[]> {
  if (bytes.length > MAX_PDF_BYTES) throw new PdfError("too-large");
  let pdfjs: Awaited<ReturnType<typeof loadEngine>>;
  try {
    pdfjs = await loadEngine();
  } catch {
    engine = null;
    throw new PdfError("unreadable");
  }
  const task = pdfjs.getDocument({
    // A copy: pdf.js transfers (detaches) the buffer it is given.
    data: bytes.slice(),
    password,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    useWorkerFetch: false,
    useSystemFonts: false,
    useWasm: false,
    disableFontFace: true,
    disableWorkerRendering: true,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    enableXfa: false,
    disableRange: true,
    disableStream: true,
    disableAutoFetch: true,
  });
  try {
    let doc: PDFDocumentProxy;
    try {
      doc = await task.promise;
    } catch (e) {
      throw new PdfError(passwordError(e) ?? "unreadable");
    }
    if (doc.numPages > MAX_PDF_PAGES) throw new PdfError("too-large");
    const items: PlacedText[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const [left, , , top] = page.view;
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const [, , , , x, y] = item.transform as number[];
        items.push({ page: n, x: x - left, y: top - y, text: item.str });
      }
      page.cleanup();
    }
    return groupLines(items);
  } catch (e) {
    if (e instanceof PdfError) throw e;
    throw new PdfError("unreadable");
  } finally {
    await task.destroy();
  }
}

function passwordError(e: unknown): PdfErrorCode | null {
  const { name, code } = (e ?? {}) as { name?: unknown; code?: unknown };
  if (name !== "PasswordException") return null;
  if (code === NEED_PASSWORD) return "needs-password";
  if (code === INCORRECT_PASSWORD) return "wrong-password";
  return null;
}

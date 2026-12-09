/**
 * `readPdf` inside a real module Web Worker, as the parse worker runs it (ADR-0099): pdf.js
 * runs in that thread, posts nothing of its own to the page and makes no request.
 */
import { afterEach, describe, expect, it } from "vitest";
import { lineText, type PdfLine } from "./lines";
import { buildPdf } from "./pdf-fixture";

interface Reply {
  lines?: PdfLine[];
  error?: string;
  requests: string[];
}

let worker: Worker | null = null;
afterEach(() => {
  worker?.terminate();
  worker = null;
});

/** Sends one PDF and returns every message the worker posted within a short settle. */
async function read(bytes: Uint8Array, password?: string): Promise<Reply[]> {
  worker = new Worker(new URL("./read-probe.worker.ts", import.meta.url), {
    type: "module",
  });
  const replies: Reply[] = [];
  const w = worker;
  await new Promise<void>((resolve, reject) => {
    w.onerror = () => reject(new Error("worker failed"));
    w.onmessage = (e: MessageEvent<Reply>) => {
      replies.push(e.data);
      setTimeout(resolve, 200);
    };
    const buffer = bytes.slice().buffer;
    w.postMessage({ bytes: buffer, password }, [buffer]);
  });
  return replies;
}

const pages = [
  [
    { x: 50, y: 700, text: "Folio 0000/00" },
    { x: 300, y: 700, text: "Units 12.345" },
  ],
];

describe("readPdf in a module worker", () => {
  it("answers with the lines only, having made no request", async () => {
    const replies = await read(await buildPdf(pages));
    expect(replies).toHaveLength(1);
    const [reply] = replies;
    expect(reply.requests).toEqual([]);
    expect(reply.lines?.map(lineText)).toEqual(["Folio 0000/00 Units 12.345"]);
  });

  it("opens an encrypted PDF and maps password errors", async () => {
    const bytes = await buildPdf(pages, { password: "s3cret" });
    expect((await read(bytes, "s3cret"))[0].lines).toHaveLength(1);
    worker?.terminate();
    const [missing] = await read(bytes);
    expect(missing).toEqual({ error: "needs-password", requests: [] });
    worker?.terminate();
    const [wrong] = await read(bytes, "guess");
    expect(wrong).toEqual({ error: "wrong-password", requests: [] });
  });
});

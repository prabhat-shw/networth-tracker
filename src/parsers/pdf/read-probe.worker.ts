/**
 * Test-only module worker (read.browser.test.tsx): runs `readPdf` the way the parse worker
 * will, and reports every fetch, XHR or nested Worker started while reading.
 */
import { PdfError, readPdf } from "./read";

const requests: string[] = [];
const g = globalThis as unknown as Record<string, unknown>;
const realFetch = globalThis.fetch;
g.fetch = (...args: Parameters<typeof fetch>) => {
  requests.push("fetch");
  return realFetch(...args);
};
for (const name of ["XMLHttpRequest", "Worker"] as const) {
  const Real = g[name] as (new (...a: unknown[]) => object) | undefined;
  if (Real)
    g[name] = class extends Real {
      constructor(...a: unknown[]) {
        requests.push(name);
        super(...a);
      }
    };
}

const scope = self as unknown as {
  onmessage:
    | ((e: MessageEvent<{ bytes: ArrayBuffer; password?: string }>) => void)
    | null;
  postMessage(reply: unknown): void;
};

scope.onmessage = async ({ data }) => {
  requests.length = 0;
  try {
    const lines = await readPdf(new Uint8Array(data.bytes), data.password);
    scope.postMessage({ lines, requests });
  } catch (e) {
    scope.postMessage({
      error: e instanceof PdfError ? e.code : "other",
      requests,
    });
  }
};

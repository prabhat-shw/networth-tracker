# ADR-0099 — PDF text reader: pdf.js in the parse worker's own thread

**Status:** Accepted · 2026-12-09 · issue #256 · builds on [ADR-0098](0098-m6-statement-import.md) §1–3, [ADR-0092](0092-import-review-screen.md)

## Context

ADR-0098 picked `pdfjs-dist` (6.5.x, Apache-2.0) to read CAS and bank PDFs as text inside
the one-shot parse worker, with no request of any kind. pdf.js normally starts its own Web
Worker from a script URL (`GlobalWorkerOptions.workerSrc`), which is a request, and a nested
worker we would have to bundle and kill. Its worker module, when imported inside any Web
Worker, also attaches itself to `self` and posts a `ready` message to the page.

## Options

- **Nested worker (`GlobalWorkerOptions.workerPort`).** pdf.js's intended setup, but the
  worker script is one more fetch and bundler-specific (`new URL` into `node_modules`).
- **In-thread (chosen).** Import pdf.js's worker module first: it sets
  `globalThis.pdfjsWorker`, and pdf.js then runs its parser in the calling thread over a
  loopback port, with no script fetched. The parse worker already isolates the file from
  the page, and terminating it ends pdf.js too.

## Decision

1. **`src/parsers/pdf/read.ts` is the only file that imports pdf.js.** It loads the
   **legacy** build: the modern build needs `Map.getOrInsertComputed`, `Math.sumPrecise`
   and `Uint8Array.fromBase64`, which Node 24 (the unit suite) and older phone browsers lack.
2. **The worker module's `ready` message is swallowed:** `postMessage` is replaced by a no-op
   while the module evaluates (only where there is no `window`), then restored. Its message
   listener on `self` stays, and ignores our messages (they don't name its target).
3. **No request:** no `cMapUrl`, `standardFontDataUrl`, `wasmUrl` or `iccUrl`;
   `useWorkerFetch`, `useWasm`, `useSystemFonts`, `isOffscreenCanvasSupported`,
   `isImageDecoderSupported` and `enableXfa` off; `disableFontFace` and
   `disableWorkerRendering` on. Non-embedded fonts (Helvetica) still give their text.
   `isEvalSupported` is gone in pdf.js 6 (no eval path left). Verbosity is `ERRORS`, so
   pdf.js logs no warnings (which can name fonts or objects).
4. **`readPdf(bytes, password?) → PdfLine[]`**, `PdfLine = { page, y, cells: { x, text }[] }`.
   `y` is points down from the page top (`view[3] − baseline`), `x` points from the left.
   Grouping is pure (`lines.ts`, `groupLines`): sort by page, y, x; an item joins the line
   whose *first* item's baseline is within 2 pt (no drift); blank items dropped, text
   trimmed. `lineText` joins cells with one space. pdf.js gets a copy of the bytes, since
   it detaches the buffer it is handed.
5. **Caps and errors:** > 20 MiB is refused before pdf.js loads, > 300 pages after the
   document opens. `PdfError.code` is one of `needs-password`, `wrong-password`,
   `too-large`, `unreadable`, with fixed messages: never the password, file text or a
   pdf.js message. The 30 s limit stays with the page that ends the worker (ADR-0092).
6. **Tests:** synthetic PDFs built in code (`pdf-fixture.ts`): Helvetica text, and AES-256
   encryption (V5 R5, WebCrypto) for the password errors. Unit tests run pdf.js in Node; a
   browser test runs it in a real module worker and checks that the page gets one reply and
   that no `fetch`, `XMLHttpRequest` or `Worker` started (pdf.js is pre-bundled in the
   browser project's `optimizeDeps`: a mid-run reload fails tests).

## Consequences

- The parse worker's bundle grows by pdf.js's worker (~1.3 MB minified), loaded only for a
  PDF (dynamic import). Wiring into the import screen is #262.
- CID fonts with no `ToUnicode` map may give wrong text without cMaps; if the owner's files
  show it (ADR-0098 §11), bundle a cMap set (same-origin, still no third party).
- Its optional `@napi-rs/canvas` (MIT, Node rendering) installs too, unused. Version bumps
  must re-run the browser test: a new default could start a request.

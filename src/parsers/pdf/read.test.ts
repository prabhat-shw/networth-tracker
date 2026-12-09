import { afterEach, describe, expect, it, vi } from "vitest";
import { buildPdf } from "./pdf-fixture";
import {
  lineText,
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  PdfError,
  type PdfErrorCode,
  readPdf,
} from "./read";

const statement = [
  [
    { x: 50, y: 750, text: "Synthetic Statement" },
    { x: 50, y: 700, text: "Folio 0000/00" },
    { x: 300, y: 700, text: "Units 12.345" },
    { x: 50, y: 680, text: "Closing (a) \\ balance" },
  ],
  [{ x: 72, y: 720, text: "Page two" }],
];

async function failure(p: Promise<unknown>): Promise<PdfError> {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(PdfError);
  return e as PdfError;
}

afterEach(() => vi.restoreAllMocks());

describe("readPdf", () => {
  it("returns the text as lines, top to bottom, page by page", async () => {
    const lines = await readPdf(await buildPdf(statement));
    expect(lines.map((l) => [l.page, lineText(l)])).toEqual([
      [1, "Synthetic Statement"],
      [1, "Folio 0000/00 Units 12.345"],
      [1, "Closing (a) \\ balance"],
      [2, "Page two"],
    ]);
    const folio = lines[1];
    expect(folio.y).toBeCloseTo(792 - 700);
    expect(folio.cells.map((c) => c.x)).toEqual([50, 300]);
  });

  it("leaves the caller's bytes usable", async () => {
    const bytes = await buildPdf(statement);
    await readPdf(bytes);
    expect(bytes.length).toBeGreaterThan(0);
    expect(await readPdf(bytes)).toHaveLength(4);
  });

  it("makes no request while reading", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    await readPdf(await buildPdf(statement));
    await readPdf(await buildPdf(statement, { password: "s3cret" }), "s3cret");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("opens an AES-256 encrypted PDF with its password", async () => {
    const bytes = await buildPdf(statement, { password: "s3cret" });
    const lines = await readPdf(bytes, "s3cret");
    expect(lines.map(lineText)).toContain("Folio 0000/00 Units 12.345");
  });

  it.each<[string | undefined, PdfErrorCode]>([
    [undefined, "needs-password"],
    ["", "needs-password"],
    ["guess", "wrong-password"],
  ])("refuses password %j with %s, never echoing it", async (pw, code) => {
    const bytes = await buildPdf(statement, { password: "s3cret" });
    const e = await failure(readPdf(bytes, pw));
    expect(e.code).toBe(code);
    expect(e.message).not.toMatch(/s3cret|guess|Folio/);
  });

  it("refuses files over 20 MiB before parsing them", async () => {
    const e = await failure(readPdf(new Uint8Array(MAX_PDF_BYTES + 1)));
    expect(e.code).toBe("too-large");
  });

  it(`refuses more than ${MAX_PDF_PAGES} pages`, async () => {
    const pages = Array.from({ length: MAX_PDF_PAGES + 1 }, () => []);
    const e = await failure(readPdf(await buildPdf(pages)));
    expect(e.code).toBe("too-large");
  });

  it.each([
    ["empty", new Uint8Array()],
    ["not a PDF", new TextEncoder().encode("Folio 1234 Units 5")],
    ["truncated", new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<")],
  ])("refuses %s as unreadable without echoing it", async (_, bytes) => {
    const e = await failure(readPdf(bytes));
    expect(e.code).toBe("unreadable");
    expect(e.message).not.toMatch(/Folio|obj/);
  });
});

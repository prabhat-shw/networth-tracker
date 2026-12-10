/**
 * Builds tiny synthetic PDFs for tests (ADR-0099): Helvetica text at given points, one
 * content stream per page, and optionally AES-256 encryption (Standard handler V5 R5)
 * under a user password. Never a real statement: the repo is public.
 */

export interface FixtureText {
  /** Points from the left edge. */
  x: number;
  /** Baseline, in points up from the bottom (PDF space). */
  y: number;
  text: string;
}

export interface FixtureOptions {
  /** Encrypts every stream with AES-256 under this user password (ASCII). */
  password?: string;
}

const enc = new TextEncoder();
const hex = (b: Uint8Array) =>
  Array.from(b, (n) => n.toString(16).padStart(2, "0")).join("");
const concat = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const sha256 = async (...parts: Uint8Array[]) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", concat(...parts)));

type Bytes = Uint8Array<ArrayBuffer>;

async function aesCbc(key: Bytes, iv: Bytes, data: Bytes) {
  const k = await crypto.subtle.importKey("raw", key, "AES-CBC", false, [
    "encrypt",
  ]);
  return new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-CBC", iv }, k, data),
  );
}

const literal = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

function pageStream(texts: FixtureText[]): Bytes {
  const ops = texts.map(
    (t) => `BT /F1 10 Tf 1 0 0 1 ${t.x} ${t.y} Tm (${literal(t.text)}) Tj ET`,
  );
  return enc.encode(ops.join("\n"));
}

/** The V5 R5 (AES-256) security handler entries for a user password. */
async function security(password: string, fileKey: Bytes) {
  const pw = enc.encode(password).slice(0, 127);
  const zero = new Uint8Array(16);
  const [uVal, uKey, oVal, oKey] = [random(8), random(8), random(8), random(8)];
  const u = concat(await sha256(pw, uVal), uVal, uKey);
  const ue = (await aesCbc(await sha256(pw, uKey), zero, fileKey)).slice(0, 32);
  // The owner password is random: tests only ever open as the user.
  const owner = random(16);
  const o = concat(await sha256(owner, oVal, u), oVal, oKey);
  const oe = (await aesCbc(await sha256(owner, oKey, u), zero, fileKey)).slice(
    0,
    32,
  );
  const perms = (await aesCbc(fileKey, zero, random(16))).slice(0, 16);
  return (
    "<< /Filter /Standard /V 5 /R 5 /Length 256 /P -4 " +
    "/CF << /StdCF << /CFM /AESV3 /AuthEvent /DocOpen /Length 32 >> >> " +
    "/StmF /StdCF /StrF /StdCF " +
    `/U <${hex(u)}> /UE <${hex(ue)}> /O <${hex(o)}> /OE <${hex(oe)}> ` +
    `/Perms <${hex(perms)}> >>`
  );
}

/** A PDF with one page per entry of `pages`, each 612 × 792 points. */
export async function buildPdf(
  pages: FixtureText[][],
  options: FixtureOptions = {},
): Promise<Uint8Array> {
  const fileKey = random(32);
  const seal = async (data: Bytes) => {
    if (options.password === undefined) return data;
    const iv = random(16);
    return concat(iv, await aesCbc(fileKey, iv, data));
  };
  const objects: (string | Uint8Array)[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (const [i, texts] of pages.entries()) {
    objects.push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] " +
        `/Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
    );
    const body = await seal(pageStream(texts));
    objects.push(
      concat(
        enc.encode(`<< /Length ${body.length} >>\nstream\n`),
        body,
        enc.encode("\nendstream"),
      ),
    );
  }
  let trailerExtra = "";
  if (options.password !== undefined) {
    objects.push(await security(options.password, fileKey));
    trailerExtra = ` /Encrypt ${objects.length} 0 R`;
  }
  const id = hex(random(16));
  const chunks: Uint8Array[] = [enc.encode("%PDF-1.7\n%\xE2\xE3\n")];
  let length = chunks[0].length;
  const offsets: number[] = [];
  for (const [i, body] of objects.entries()) {
    offsets.push(length);
    const chunk = concat(
      enc.encode(`${i + 1} 0 obj\n`),
      typeof body === "string" ? enc.encode(body) : body,
      enc.encode("\nendobj\n"),
    );
    chunks.push(chunk);
    length += chunk.length;
  }
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R /ID [<${id}> <${id}>]${trailerExtra} >>`,
    "startxref",
    String(length),
    "%%EOF",
    "",
  ].join("\n");
  chunks.push(enc.encode(xref));
  return concat(...chunks);
}

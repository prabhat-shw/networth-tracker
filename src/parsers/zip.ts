/**
 * Reads every entry of a ZIP archive in the browser (ADR-0083). Stored (method 0) and
 * deflated (method 8) entries, inflated with `DecompressionStream("deflate-raw")`, which
 * the browser and Node ≥24 both provide. Entries are found through the central directory,
 * so archives that put sizes in a data descriptor still read.
 *
 * Hostile input is bounded: an entry-count cap, a per-entry cap and a total cap on the
 * inflated bytes, enforced while inflating (not trusted from the headers), so a zip bomb
 * stops at the cap. Encrypted entries, ZIP64 and multi-disk archives are refused.
 */

export class ZipError extends Error {
  override name = "ZipError";
}

export interface ZipCaps {
  /** Most entries an archive may list. */
  maxEntries: number;
  /** Most inflated bytes in one entry. */
  maxEntryBytes: number;
  /** Most inflated bytes across all entries. */
  maxTotalBytes: number;
}

export const ZIP_CAPS: ZipCaps = {
  maxEntries: 2000,
  maxEntryBytes: 32 * 1024 * 1024,
  maxTotalBytes: 64 * 1024 * 1024,
};

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const ZIP64_LOCATOR = 0x07064b50;

interface DirEntry {
  name: string;
  method: number;
  compressed: number;
  size: number;
  local: number;
}

/** Every entry's bytes by name, in archive order. Throws `ZipError` on anything unreadable. */
export async function readZip(
  zip: Uint8Array,
  caps: ZipCaps = ZIP_CAPS,
): Promise<Map<string, Uint8Array>> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (const e of directory(zip, v, caps)) {
    if (e.size > caps.maxEntryBytes || total + e.size > caps.maxTotalBytes)
      throw new ZipError(`zip entry ${e.name} is larger than allowed`);
    if (e.local + 30 > zip.length || v.getUint32(e.local, true) !== LOCAL)
      throw new ZipError("bad zip entry header");
    const start =
      e.local +
      30 +
      v.getUint16(e.local + 26, true) +
      v.getUint16(e.local + 28, true);
    if (start + e.compressed > zip.length)
      throw new ZipError("truncated zip entry");
    const raw = zip.subarray(start, start + e.compressed);
    const limit = Math.min(caps.maxEntryBytes, caps.maxTotalBytes - total);
    const data = e.method === 0 ? raw : await inflate(raw, limit, e.name);
    if (data.length !== e.size)
      throw new ZipError(`zip entry ${e.name} has the wrong size`);
    total += data.length;
    if (!e.name.endsWith("/")) out.set(e.name, data);
  }
  return out;
}

function directory(zip: Uint8Array, v: DataView, caps: ZipCaps): DirEntry[] {
  // The end-of-central-directory record sits in the last 22 + 65535 (comment) bytes.
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--)
    if (v.getUint32(i, true) === EOCD) {
      end = i;
      break;
    }
  if (end < 0) throw new ZipError("not a zip archive");
  if (end >= 20 && v.getUint32(end - 20, true) === ZIP64_LOCATOR)
    throw new ZipError("ZIP64 archives are not supported");
  if (v.getUint16(end + 4, true) !== 0 || v.getUint16(end + 6, true) !== 0)
    throw new ZipError("multi-part zip archives are not supported");
  const count = v.getUint16(end + 10, true);
  if (count === 0) throw new ZipError("empty zip archive");
  if (count > caps.maxEntries)
    throw new ZipError("zip archive has too many entries");
  const names = new TextDecoder("utf-8", { fatal: false });
  const entries: DirEntry[] = [];
  let p = v.getUint32(end + 16, true);
  for (let i = 0; i < count; i++) {
    if (p + 46 > zip.length || v.getUint32(p, true) !== CENTRAL)
      throw new ZipError("bad zip directory");
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const compressed = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const name = names.decode(zip.subarray(p + 46, p + 46 + nameLen));
    if (flags & 0x41)
      throw new ZipError("encrypted zip entries are not supported");
    if ([compressed, size, local].includes(0xffffffff))
      throw new ZipError("ZIP64 archives are not supported");
    if (method !== 0 && method !== 8)
      throw new ZipError(`unsupported zip compression (method ${method})`);
    if (method === 0 && compressed !== size)
      throw new ZipError("bad stored zip entry");
    entries.push({ name, method, compressed, size, local });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return entries;
}

/** Inflates raw deflate data, stopping as soon as the output passes `limit` bytes. */
async function inflate(
  raw: Uint8Array,
  limit: number,
  name: string,
): Promise<Uint8Array> {
  const input = new ReadableStream<BufferSource>({
    start(c) {
      c.enqueue(new Uint8Array(raw)); // an ArrayBuffer-backed copy, as streams require
      c.close();
    },
  });
  const reader = input
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > limit) {
        await reader.cancel().catch(() => {});
        throw new ZipError(`zip entry ${name} is larger than allowed`);
      }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof ZipError) throw e;
    throw new ZipError(`zip entry ${name} is corrupt`);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

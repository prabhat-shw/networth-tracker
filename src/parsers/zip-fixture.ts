/**
 * Test-only: builds small ZIP archives in memory so parser tests never need a binary
 * fixture (or real household data). CRCs are written as zero; the reader doesn't check them.
 */

export interface FixtureEntry {
  name: string;
  data: string | Uint8Array;
  /** Deflate the entry (method 8) instead of storing it. */
  deflate?: boolean;
  /** General-purpose flags, e.g. 0x1 to mark it encrypted. */
  flags?: number;
  /** Overrides the uncompressed size written in the directory. */
  size?: number;
}

export async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new ReadableStream<BufferSource>({
    start(c) {
      c.enqueue(new Uint8Array(data));
      c.close();
    },
  }).pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function makeZip(entries: FixtureEntry[]): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const locals: number[] = [];
  const central: number[] = [];
  for (const e of entries) {
    const name = enc.encode(e.name);
    const plain = typeof e.data === "string" ? enc.encode(e.data) : e.data;
    const body = e.deflate ? await deflateRaw(plain) : plain;
    const fields = (sig: number) => [
      ...u32(sig),
      ...(sig === 0x02014b50 ? u16(20) : []), // version made by
      ...u16(20),
      ...u16(e.flags ?? 0),
      ...u16(e.deflate ? 8 : 0),
      ...u32(0), // time + date
      ...u32(0), // crc
      ...u32(body.length),
      ...u32(e.size ?? plain.length),
      ...u16(name.length),
      ...u16(0), // extra
    ];
    const offset = locals.length;
    locals.push(...fields(0x04034b50), ...name, ...body);
    central.push(
      ...fields(0x02014b50),
      ...u16(0), // comment
      ...u16(0), // disk
      ...u16(0), // internal attrs
      ...u32(0), // external attrs
      ...u32(offset),
      ...name,
    );
  }
  const end = [
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(entries.length),
    ...u16(entries.length),
    ...u32(central.length),
    ...u32(locals.length),
    ...u16(0),
  ];
  return new Uint8Array([...locals, ...central, ...end]);
}

function u16(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff];
}

function u32(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}

import { describe, expect, it } from "vitest";
import { readZip, ZIP_CAPS, ZipError } from "./zip";
import { makeZip } from "./zip-fixture";

const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);

describe("readZip", () => {
  it("reads stored and deflated entries, skipping directories", async () => {
    const zip = await makeZip([
      { name: "a.txt", data: "stored body" },
      { name: "dir/", data: "" },
      {
        name: "dir/b.xml",
        data: "<x>deflated ₹ body</x>".repeat(50),
        deflate: true,
      },
    ]);
    const out = await readZip(zip);
    expect([...out.keys()]).toEqual(["a.txt", "dir/b.xml"]);
    expect(text(out.get("a.txt"))).toBe("stored body");
    expect(text(out.get("dir/b.xml"))).toBe(
      "<x>deflated ₹ body</x>".repeat(50),
    );
  });

  it("refuses bytes that are not a zip", async () => {
    await expect(
      readZip(new TextEncoder().encode("Name,Value\nA,1")),
    ).rejects.toThrow(new ZipError("not a zip archive"));
    await expect(readZip(new Uint8Array(0))).rejects.toThrow(ZipError);
  });

  it("refuses encrypted entries", async () => {
    const zip = await makeZip([{ name: "a.txt", data: "secret", flags: 0x1 }]);
    await expect(readZip(zip)).rejects.toThrow(/encrypted/);
  });

  it("refuses unsupported compression and ZIP64 markers", async () => {
    const zip = await makeZip([{ name: "a.txt", data: "x" }]);
    const methodAt = zip.length - 22 - (46 + 5) + 10; // central entry's method field
    zip[methodAt] = 12; // bzip2
    await expect(readZip(zip)).rejects.toThrow(/unsupported zip compression/);
    const big = await makeZip([{ name: "a.txt", data: "x", size: 0xffffffff }]);
    await expect(readZip(big)).rejects.toThrow(/ZIP64/);
  });

  it("stops a zip bomb at the per-entry cap while inflating", async () => {
    const zeros = new Uint8Array(1024 * 1024);
    // The header lies (claims 10 bytes); the cap still holds during inflation.
    const zip = await makeZip([
      { name: "bomb", data: zeros, deflate: true, size: 10 },
    ]);
    expect(zip.length).toBeLessThan(5000);
    const caps = { ...ZIP_CAPS, maxEntryBytes: 64 * 1024 };
    await expect(readZip(zip, caps)).rejects.toThrow(/larger than allowed/);
  });

  it("enforces the total and entry-count caps", async () => {
    const zip = await makeZip([
      { name: "a", data: "x".repeat(600), deflate: true },
      { name: "b", data: "y".repeat(600), deflate: true },
    ]);
    await expect(
      readZip(zip, { ...ZIP_CAPS, maxTotalBytes: 1000 }),
    ).rejects.toThrow(/larger than allowed/);
    await expect(readZip(zip, { ...ZIP_CAPS, maxEntries: 1 })).rejects.toThrow(
      /too many entries/,
    );
    await expect(
      readZip(zip, { ...ZIP_CAPS, maxTotalBytes: 1200 }),
    ).resolves.toHaveProperty("size", 2);
  });

  it("fails cleanly on corrupt or truncated data", async () => {
    const zip = await makeZip([
      { name: "a", data: "hello ".repeat(100), deflate: true },
    ]);
    const body = zip.subarray(31, 41);
    body.fill(0xff);
    await expect(readZip(zip)).rejects.toThrow(ZipError);
    const short = await makeZip([{ name: "a", data: "stored" }]);
    await expect(readZip(short.subarray(10))).rejects.toThrow(ZipError);
  });

  it("rejects an entry whose inflated size differs from the directory", async () => {
    const zip = await makeZip([
      { name: "a", data: "abc", deflate: true, size: 4 },
    ]);
    await expect(readZip(zip)).rejects.toThrow(/wrong size/);
  });
});

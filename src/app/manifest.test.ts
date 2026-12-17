import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";

/** Width and height from a PNG's header. */
const pngSize = (path: string) => {
  const png = readFileSync(path);
  expect(png.toString("latin1", 1, 4), path).toBe("PNG");
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
};

describe("web app manifest (ADR-0130)", () => {
  const m = manifest();

  it("opens in its own window, inside this origin", () => {
    expect(m.display).toBe("standalone");
    for (const path of [m.id, m.start_url, m.scope]) expect(path).toBe("/");
  });

  it("has the icons Android asks for, and each file is the size it says", () => {
    const icons = m.icons ?? [];
    const plain = icons.filter((i) => !i.purpose).map((i) => i.sizes);
    expect(plain).toEqual(["192x192", "512x512"]);
    expect(icons.some((i) => i.purpose === "maskable")).toBe(true);
    for (const icon of icons) {
      expect(icon.src).toMatch(/^\/icons\//);
      expect(pngSize(`public${icon.src}`)).toBe(icon.sizes);
    }
  });

  it("has an icon for iPhones", () => {
    expect(pngSize("src/app/apple-icon.png")).toBe("180x180");
  });
});

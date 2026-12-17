// Draws the app icons from one shape (#352, ADR-0130): `node scripts/make-icons.mjs`. Run it only
// when the shape changes; the files it writes are committed.
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";

/** Three rising bars on a dark square. `scale` shrinks the bars, `radius` rounds the square. */
const svg = (
  scale,
  radius,
) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${radius}" fill="#0d0d0d"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <rect x="106" y="276" width="80" height="130" rx="16" fill="#f9f9f7"/>
    <rect x="216" y="196" width="80" height="210" rx="16" fill="#f9f9f7"/>
    <rect x="326" y="106" width="80" height="300" rx="16" fill="#1baf7a"/>
  </g>
</svg>
`;

// Phones cut their own shape: those icons fill the square, and Android may keep only the middle 80%.
const files = [
  ["public/icons/icon-192.png", 192, svg(1, 96)],
  ["public/icons/icon-512.png", 512, svg(1, 96)],
  ["public/icons/maskable-512.png", 512, svg(0.75, 0)],
  ["src/app/apple-icon.png", 180, svg(0.85, 0)],
];

writeFileSync("src/app/icon.svg", svg(1, 96));
const browser = await chromium.launch({ channel: "chrome" });
for (const [path, size, source] of files) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
  });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${source}`,
  );
  await page.screenshot({ path, omitBackground: true });
  await page.close();
}
await browser.close();

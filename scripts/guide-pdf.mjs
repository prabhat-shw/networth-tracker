// Builds user-guide.pdf from docs/guide/*.md (#230, ADR-0087) with Playwright's Chromium
// `page.pdf()`. No Markdown dependency: the guide is ours, so it sticks to the subset below
// (headings, paragraphs, lists, quotes, images, links, bold, italic, code). Images are inlined
// as data URIs, so nothing is fetched. README.md comes first, then the rest by file name.
import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { chromium } from "@playwright/test";

const DIR = "docs/guide";
const OUT = process.argv[2] ?? "user-guide.pdf";
const MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};

const esc = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function image(src) {
  const type = MIME[extname(src).toLowerCase()];
  if (!type || /^[a-z]+:/i.test(src))
    throw new Error(`Unsupported image: ${src}`);
  return `data:${type};base64,${readFileSync(join(DIR, src)).toString("base64")}`;
}

function inline(text) {
  return esc(text)
    .replace(
      /!\[([^\]]*)\]\(([^)\s]+)\)/g,
      (_m, alt, src) => `<img alt="${alt}" src="${image(src)}">`,
    )
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t, href) =>
      /^https?:/.test(href) ? `<a href="${href}">${t}</a>` : t,
    )
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

/** One file's Markdown as HTML; blocks are separated by blank lines. */
export function toHtml(md) {
  const out = [];
  for (const block of md.replace(/\r/g, "").split(/\n{2,}/)) {
    // An indented line continues the list item above it.
    const lines = [];
    for (const l of block.split("\n")) {
      if (l.trim() === "") continue;
      const item = /^\s*([-*]|\d+\.) /.test(l);
      if (lines.length > 0 && /^\s/.test(l) && !item)
        lines[lines.length - 1] += ` ${l.trim()}`;
      else lines.push(l);
    }
    if (lines.length === 0) continue;
    const head = /^(#{1,4}) (.*)$/.exec(lines[0]);
    if (head && lines.length === 1) {
      const n = head[1].length;
      out.push(`<h${n}>${inline(head[2])}</h${n}>`);
    } else if (lines.every((l) => /^\s*[-*] /.test(l))) {
      out.push(
        `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*] /, ""))}</li>`).join("")}</ul>`,
      );
    } else if (lines.every((l) => /^\s*\d+\. /.test(l))) {
      out.push(
        `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+\. /, ""))}</li>`).join("")}</ol>`,
      );
    } else if (lines.every((l) => l.startsWith(">"))) {
      out.push(
        `<blockquote>${inline(lines.map((l) => l.replace(/^>\s?/, "")).join(" "))}</blockquote>`,
      );
    } else if (head) {
      throw new Error(`Heading needs a blank line after it: ${lines[0]}`);
    } else {
      out.push(`<p>${inline(lines.join(" "))}</p>`);
    }
  }
  return out.join("\n");
}

const STYLE = `
  body { font: 11pt/1.5 system-ui, sans-serif; color: #171717; max-width: 42rem; margin: 0 auto; }
  h1 { font-size: 20pt; page-break-before: always; } h1:first-child { page-break-before: auto; }
  h2 { font-size: 14pt; margin-top: 1.5em; } h3 { font-size: 12pt; }
  img { max-width: 100%; max-height: 120mm; display: block; margin: 0.5em auto;
        border: 1px solid #ddd; border-radius: 6px; page-break-inside: avoid; }
  blockquote { border-left: 3px solid #2a78d6; margin: 1em 0; padding-left: 1em; color: #404040; }
  code { font-size: 10pt; background: #f4f4f4; padding: 0 0.2em; border-radius: 3px; }
`;

const files = readdirSync(DIR)
  .filter((f) => f.endsWith(".md"))
  .sort((a, b) =>
    a === "README.md" ? -1 : b === "README.md" ? 1 : a.localeCompare(b),
  );
const body = files
  .map((f) => toHtml(readFileSync(join(DIR, f), "utf8")))
  .join("\n");

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  // Nothing in the guide needs the network; refuse it, so the PDF is built from the repo only.
  await page.route("**/*", (route) => route.abort());
  await page.setContent(
    `<!doctype html><meta charset="utf-8"><title>NetWorth user guide</title><style>${STYLE}</style>${body}`,
  );
  await page.pdf({
    path: OUT,
    format: "A4",
    margin: { top: "18mm", bottom: "18mm", left: "16mm", right: "16mm" },
    printBackground: true,
  });
  console.log(`Wrote ${OUT} from ${files.length} page(s)`);
} finally {
  await browser.close();
}

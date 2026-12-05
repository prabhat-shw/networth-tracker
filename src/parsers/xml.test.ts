import { describe, expect, it } from "vitest";
import { decodeEntities, tokens, XmlError } from "./xml";

describe("decodeEntities", () => {
  it("decodes the predefined entities and numeric references", () => {
    expect(
      decodeEntities("a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos;"),
    ).toBe("a & b <c> \"d\" 'e'");
    expect(decodeEntities("&#8377; &#x20B9; &#x1F600;")).toBe("₹ ₹ 😀");
  });

  it("refuses unknown or broken entities", () => {
    expect(() => decodeEntities("&nbsp;")).toThrow(XmlError);
    expect(() => decodeEntities("a & b")).toThrow(XmlError);
    expect(() => decodeEntities("&#0;")).toThrow(XmlError);
    expect(() => decodeEntities("&#xD800;")).toThrow(XmlError);
  });
});

describe("tokens", () => {
  it("yields elements with local names, attributes, text and CDATA", () => {
    const xml = `<?xml version="1.0"?>
<!-- a comment --><x:root xmlns:x="urn:x" a='1' x:b="&amp;"><x:c/>t&lt;<![CDATA[<raw>]]></x:root>`;
    expect([...tokens(xml)]).toEqual([
      { kind: "open", name: "root", attrs: { a: "1", b: "&" }, empty: false },
      { kind: "open", name: "c", attrs: {}, empty: true },
      { kind: "text", text: "t<" },
      { kind: "text", text: "<raw>" },
      { kind: "close", name: "root" },
    ]);
  });

  it("refuses unbalanced, unterminated and DTD-bearing documents", () => {
    for (const bad of [
      "<a><b></a>",
      "<a>",
      "<a",
      "<a><!-- x",
      '<!DOCTYPE a [<!ENTITY e "x">]><a/>',
      "junk<a/>",
      "<a b=1/>",
    ])
      expect(() => [...tokens(bad)], bad).toThrow(XmlError);
  });
});

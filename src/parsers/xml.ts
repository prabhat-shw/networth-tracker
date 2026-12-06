/**
 * A small, strict XML tokenizer for the few parts of an .xlsx the reader needs (ADR-0083).
 * Not a general parser: no DTDs (refused, so no entity-expansion tricks), only the five
 * predefined entities and numeric character references. Tags must balance. Namespace
 * prefixes are dropped from element and attribute names; `xmlns` declarations are skipped.
 * No `DOMParser`, so it runs in Node's unit suite and in a Web Worker alike.
 */

export class XmlError extends Error {
  override name = "XmlError";
}

export type XmlToken =
  | {
      kind: "open";
      name: string;
      attrs: Record<string, string>;
      empty: boolean;
    }
  | { kind: "close"; name: string }
  | { kind: "text"; text: string };

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** Decodes the predefined entities and `&#N;` / `&#xH;`. Throws on anything else. */
export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&([^;&\s]*);?/g, (whole, ref: string) => {
    if (!whole.endsWith(";")) throw new XmlError("bad XML entity");
    if (ref in ENTITIES) return ENTITIES[ref];
    const m = /^#(?:x([0-9a-fA-F]+)|([0-9]+))$/.exec(ref);
    if (!m) throw new XmlError(`unknown XML entity &${ref};`);
    const code = m[1] ? Number.parseInt(m[1], 16) : Number(m[2]);
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff))
      throw new XmlError("bad XML character reference");
    return String.fromCodePoint(code);
  });
}

const local = (name: string) => name.slice(name.indexOf(":") + 1);

const NAME = /^[A-Za-z_][\w.:-]*/;
const ATTR = /\s*([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;

/** The document's tokens in order. Throws `XmlError` on malformed input. */
export function* tokens(xml: string): Generator<XmlToken> {
  const stack: string[] = [];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    const textEnd = lt < 0 ? xml.length : lt;
    if (textEnd > i) {
      const text = xml.slice(i, textEnd);
      if (stack.length > 0) yield { kind: "text", text: decodeEntities(text) };
      else if (text.trim()) throw new XmlError("text outside the root element");
    }
    if (lt < 0) break;
    if (xml.startsWith("<?", lt)) i = after(xml, "?>", lt);
    else if (xml.startsWith("<!--", lt)) i = after(xml, "-->", lt);
    else if (xml.startsWith("<![CDATA[", lt)) {
      const end = after(xml, "]]>", lt);
      if (stack.length === 0)
        throw new XmlError("CDATA outside the root element");
      yield { kind: "text", text: xml.slice(lt + 9, end - 3) };
      i = end;
    } else if (xml.startsWith("<!", lt)) {
      throw new XmlError("XML document type declarations are not supported");
    } else if (xml[lt + 1] === "/") {
      const end = after(xml, ">", lt);
      const name = xml.slice(lt + 2, end - 1).trim();
      if (stack.pop() !== name) throw new XmlError(`unbalanced </${name}>`);
      yield { kind: "close", name: local(name) };
      i = end;
    } else {
      const [token, end] = openTag(xml, lt);
      if (!token.empty) stack.push(token.raw);
      yield {
        kind: "open",
        name: local(token.raw),
        attrs: token.attrs,
        empty: token.empty,
      };
      i = end;
    }
  }
  if (stack.length > 0)
    throw new XmlError(`unclosed <${stack[stack.length - 1]}>`);
}

function after(xml: string, marker: string, from: number): number {
  const at = xml.indexOf(marker, from);
  if (at < 0) throw new XmlError("unterminated XML markup");
  return at + marker.length;
}

function openTag(
  xml: string,
  lt: number,
): [{ raw: string; attrs: Record<string, string>; empty: boolean }, number] {
  const name = NAME.exec(xml.slice(lt + 1, lt + 256));
  if (!name) throw new XmlError("bad XML tag");
  const attrs: Record<string, string> = {};
  let i = lt + 1 + name[0].length;
  for (;;) {
    ATTR.lastIndex = i;
    const m = ATTR.exec(xml);
    if (!m) break;
    const key = m[1];
    if (key !== "xmlns" && !key.startsWith("xmlns:"))
      attrs[local(key)] = decodeEntities(m[2] ?? m[3]);
    i = ATTR.lastIndex;
  }
  while (i < xml.length && /\s/.test(xml[i])) i++;
  if (xml.startsWith("/>", i))
    return [{ raw: name[0], attrs, empty: true }, i + 2];
  if (xml[i] === ">") return [{ raw: name[0], attrs, empty: false }, i + 1];
  throw new XmlError(`bad XML tag <${name[0]}>`);
}

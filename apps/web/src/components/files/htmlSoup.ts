import type { XmlNode } from "./documentPreviewXml";
import { PreviewError } from "./previewFailure";

const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_NODES = 100_000;
const MAX_DEPTH = 100;

function elementName(element: Element) {
  const name = element.tagName.toLowerCase();
  // The HTML parser lowercases SVG names. Restore the one office/epub markup depends on.
  return name === "fedropshadow" ? "feDropShadow" : name;
}

function attributes(element: Element) {
  const attrs: Record<string, string> = {};
  for (const attr of element.attributes) {
    const prefix = attr.prefix;
    attrs[prefix ? `${prefix}:${attr.localName}` : attr.localName] = attr.value;
  }
  return attrs;
}

function convert(node: Node, depth: number, count: { value: number }): XmlNode[] {
  if (depth > MAX_DEPTH) throw new PreviewError({ code: "xml-too-deep" });
  if (++count.value > MAX_NODES) throw new PreviewError({ code: "xml-too-much-content" });
  if (node.nodeType === Node.TEXT_NODE) {
    return [{ name: "#text", attrs: {}, children: [], text: node.textContent ?? "" }];
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const element = node as Element;
  return [
    {
      name: elementName(element),
      attrs: attributes(element),
      children: [...element.childNodes].flatMap((child) => convert(child, depth + 1, count)),
      text: "",
    },
  ];
}

/** Browser HTML recovery for legacy EPUB tag soup. parse5 is not installed in this tree. */
export function parseHtmlSoup(source: string): XmlNode {
  if (source.length > MAX_HTML_BYTES || typeof DOMParser === "undefined") {
    throw new PreviewError({ code: "xml-invalid" });
  }
  const document = new DOMParser().parseFromString(source, "text/html");
  const count = { value: 0 };
  return {
    name: "root",
    attrs: {},
    children: [...document.childNodes].flatMap((node) => convert(node, 0, count)),
    text: "",
  };
}

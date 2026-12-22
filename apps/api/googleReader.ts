import { Parser } from "htmlparser2";
import { mailLink } from "./mailFormatting";

// Preserve readable structure as text. Never keep a sender's elements,
// attributes or CSS. The browser receives no HTML to parse or load.
const hidden = new Set([
  "head",
  "title",
  "style",
  "script",
  "template",
  "noscript",
  "svg",
  "object",
  "iframe",
  "audio",
  "video",
  "canvas",
  "button",
  "select",
  "textarea",
]);
const blocks = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "div",
  "footer",
  "header",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "li",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tr",
  "ul",
]);

export function readableHtml(html: string) {
  let skipped = 0,
    quote = 0,
    pre = 0,
    size = 0,
    depth = 0;
  let pendingSpace = false,
    start = true;
  const output: string[] = [];
  const anchors: { target?: string; offset: number }[] = [];
  const add = (text: string) => {
    output.push(text);
    size += text.length;
  };
  function line() {
    if (!start) add("\n");
    pendingSpace = false;
    start = true;
  }
  function write(text: string) {
    if (!text || size >= 50000) return;
    if (!pre) {
      pendingSpace ||= /^\s/.test(text);
      text = text.replace(/\s+/g, " ");
      if (!text.trim()) return;
    }
    if (start && quote) add(">".repeat(Math.min(quote, 5)) + " ");
    if (!start && pendingSpace) add(" ");
    pendingSpace = !pre && text.endsWith(" ");
    add(pre ? text : text.trim());
    start = false;
  }
  const parser = new Parser({
    onopentag(name, attrs) {
      if (++depth > 128 || size >= 50000) {
        parser.pause();
        return;
      }
      if (
        skipped ||
        hidden.has(name) ||
        "hidden" in attrs ||
        attrs["aria-hidden"] === "true" ||
        /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(
          attrs.style || "",
        )
      ) {
        skipped++;
        return;
      }
      if (blocks.has(name)) line();
      if (name === "blockquote") quote++;
      if (name === "pre") pre++;
      if (name === "li") write("• ");
      if (name === "a")
        anchors.push({
          target: mailLink(attrs.href || ""),
          offset: output.length,
        });
      if (name === "img" && attrs.alt) write(attrs.alt.slice(0, 240));
    },
    ontext(text) {
      if (skipped) return;
      if (!pre) return write(text);
      text.split(/\r\n?|\n/).forEach((part, i) => {
        if (i) line();
        write(part);
      });
    },
    onclosetag(name) {
      depth--;
      if (skipped) {
        skipped--;
        return;
      }
      if (name === "a") {
        const anchor = anchors.pop();
        if (
          anchor?.target &&
          output.slice(anchor.offset).join("").trim() !== anchor.target
        )
          write(" <" + anchor.target + ">");
      }
      if (name === "td" || name === "th") pendingSpace = true;
      if (name === "blockquote") quote--;
      if (name === "pre") pre--;
      if (blocks.has(name)) line();
    },
  });
  // Bound tag parsing separately from the output limit. Large newsletters
  // often contain more markup than text.
  parser.end(html.slice(0, 512000));
  return output.join("").trim().slice(0, 50000);
}

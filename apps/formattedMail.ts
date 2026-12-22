import { Parser } from "htmlparser2";

const allowed = new Set([
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "strike",
  "ul",
  "ol",
  "li",
  "div",
  "p",
  "blockquote",
  "br",
  "a",
]);
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export const asHTML = (text: string) => escape(text).replace(/\r?\n/g, "<br>");
export function linkTarget(value: string) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}
// Use the same small formatting vocabulary in preview, Gmail drafts and delivery.
export function formattedMail(input: string) {
  let html = "",
    plain = "",
    hidden = 0;
  const ignored = new Set([
    "script",
    "style",
    "iframe",
    "svg",
    "object",
    "template",
    "head",
  ]);
  const links: string[] = [];
  const lists: number[] = [];
  function newline() {
    if (plain && !plain.endsWith("\n")) plain += "\n";
  }
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (ignored.has(tag)) hidden++;
      if (hidden || !allowed.has(tag)) return;
      if (tag === "a") {
        const link = linkTarget(attrs.href || "");
        links.push(link);
        if (link) html += '<a href="' + escape(link) + '">';
        return;
      }
      if (["p", "div", "li", "blockquote"].includes(tag)) newline();
      if (tag === "ol" || tag === "ul") lists.push(tag === "ol" ? 1 : 0);
      if (tag === "li")
        plain += lists.at(-1) ? String(lists[lists.length - 1]++) + ". " : "• ";
      if (tag === "br") plain += "\n";
      html += "<" + tag + ">";
    },
    ontext(value) {
      if (!hidden) {
        html += escape(value);
        plain += value;
      }
    },
    onclosetag(tag) {
      if (ignored.has(tag)) {
        hidden--;
        return;
      }
      if (hidden || !allowed.has(tag) || tag === "br") return;
      if (tag === "a") {
        const link = links.pop();
        if (!link) return;
        if (!plain.endsWith(link)) plain += " (" + link + ")";
      }
      if (tag === "ol" || tag === "ul") lists.pop();
      if (["p", "div", "li", "blockquote"].includes(tag)) newline();
      html += "</" + tag + ">";
    },
  });
  parser.end(input);
  return { html, plain: plain.replace(/\n$/, "") };
}

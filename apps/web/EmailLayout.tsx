import { createElement, type CSSProperties, type ReactNode } from "react";
import { parseDocument } from "htmlparser2";

// Build a new React tree from inert tokens. Never attach the sender's HTML,
// selectors, event handlers, remote resources or arbitrary CSS to the DOM.
const allowed = new Set(
  "div span p br hr strong b em i u s del small sub sup blockquote pre code h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table caption thead tbody tfoot tr td th a mark".split(
    " ",
  ),
);
const omit = new Set(
  "head title style script svg math template noscript iframe object embed audio video input button textarea select".split(
    " ",
  ),
);
const properties = new Set(
  "color background-color font-family font-size font-weight font-style text-align text-decoration line-height letter-spacing vertical-align border border-color border-radius border-collapse border-spacing border-top border-bottom border-left border-right padding padding-left padding-right padding-top padding-bottom margin margin-left margin-right margin-top margin-bottom width max-width white-space".split(
    " ",
  ),
);
function styles(a: Record<string, string>) {
  const out: Record<string, string> = {};
  const declarations = [
    ["color", a.color],
    ["background-color", a.bgcolor],
    ["text-align", a.align],
    ["vertical-align", a.valign],
    ["font-family", a.face],
    ["width", /^\d+$/.test(a.width) ? a.width + "px" : a.width],
    ...(a.style || "").split(";").map((rule) => rule.split(":")),
  ];
  for (const [key, value] of declarations) {
    const prop = key.trim().toLowerCase();
    if (!properties.has(prop) || !value) continue;
    const v = value.trim().replace(/\s*!important$/i, "");
    if (
      v.length > 100 ||
      !/^(?:[a-z\d#%., '"\-]+|rgba?\([\d.,% ]+\))$/i.test(v) ||
      /-\d|\d[eE][+-]?\d/.test(v) ||
      ((v.match(/\d+(?:\.\d+)?/g) || []).some((x) => Number(x) > 1200) &&
        !v.startsWith("#"))
    )
      continue;
    if (
      prop === "font-size" &&
      !/^(?:(?:[89]|[1-5]\d|6[0-4])(?:\.\d+)?(?:px|pt)|[0-3](?:\.\d+)?r?em|\d{2}|1\d\d)%?$/i.test(
        v,
      )
    )
      continue;
    out[prop.replace(/-([a-z])/g, (_, x) => x.toUpperCase())] = v;
  }
  return out as CSSProperties;
}
export function plainLayout(body: string) {
  return body.split(/(https?:\/\/[^\s<>"]+)/gi).map((part, i) => {
    const props = i % 2 ? safeLink(part) : null;
    return props ? (
      <a key={i} {...props} href={props.href}>
        {part}
      </a>
    ) : (
      part
    );
  });
}
function safeLink(raw: string) {
  try {
    const url = new URL(raw);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password)
      return {
        href: url.href,
        title: url.hostname,
        target: "_blank",
        rel: "noopener noreferrer nofollow",
        referrerPolicy: "no-referrer" as const,
      };
  } catch {
    /* Leave the label as text. */
  }
}
export function emailLayout(html: string) {
  if (!html || html.length > 250000) return null;
  const doc = parseDocument(html);
  let budget = 6000,
    readable = false;
  function render(
    n: (typeof doc.children)[number],
    key: number,
    depth = 0,
  ): ReactNode {
    if (--budget < 0 || depth > 50) {
      budget = -1;
      return null;
    }
    if (n.type === "text") {
      if (n.data.trim()) readable = true;
      return n.data;
    }
    if (n.type !== "tag" || omit.has(n.name)) return null;
    const a = n.attribs;
    if (
      "hidden" in a ||
      /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all)/i.test(
        a.style || "",
      )
    )
      return null;
    if (n.name === "img") return a.alt ? "[" + a.alt + "]" : null;
    const tag = allowed.has(n.name)
      ? n.name
      : n.name === "font"
        ? "span"
        : "div";
    const props: Record<string, unknown> = { key, style: styles(a) };
    if (n.name === "center")
      props.style = { ...styles(a), textAlign: "center" };
    if (/^(rtl|ltr|auto)$/.test(a.dir)) props.dir = a.dir;
    if (tag === "br" || tag === "hr") return createElement(tag, props);
    if (tag === "td" || tag === "th") {
      if (+a.colspan > 0 && +a.colspan <= 50) props.colSpan = +a.colspan;
      if (+a.rowspan > 0 && +a.rowspan <= 100) props.rowSpan = +a.rowspan;
    }
    if (tag === "a") Object.assign(props, safeLink(a.href));
    const children = n.children.map((child, i) => render(child, i, depth + 1));
    if (tag === "a" && props.title)
      children.push(
        <small key="domain" dir="ltr">
          {" "}
          ({String(props.title)})
        </small>,
      );
    return createElement(tag, props, children);
  }
  const result = doc.children.map((node, i) => render(node, i));
  return readable && budget >= 0 ? result : null;
}

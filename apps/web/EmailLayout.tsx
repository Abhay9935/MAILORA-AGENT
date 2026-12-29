import { createElement, type CSSProperties, type ReactNode } from "react";
import { hiddenMail, destination } from "../mailContent";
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
  "color background-color font-family font-size font-weight font-style text-align text-decoration line-height vertical-align border border-color border-radius border-collapse border-spacing border-top border-bottom border-left border-right padding padding-left padding-right padding-top padding-bottom margin-top margin-bottom".split(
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
    if (
      /^(padding|margin|border)/.test(prop) &&
      /\d/.test(v) &&
      !v
        .split(/\s+/)
        .every((x) =>
          /^([a-z]+|#[0-9a-f]{3,8}|0|(?:\d|1\d|2[0-4])px)$/i.test(x),
        )
    )
      continue;
    if (prop === "line-height" && !/^[12](?:\.\d+)?$/.test(v)) continue;
    out[prop.replace(/-([a-z])/g, (_, x) => x.toUpperCase())] = v;
  }
  return out as CSSProperties;
}
export function plainLayout(body: string) {
  return body.split(/(https?:\/\/[^\s<>"]+)/gi).map((part, i) => {
    const props = i % 2 ? safeLink(part) : null;
    return props ? (
      <a key={i} {...props} href={props.href}>
        {part.length > 64 || part.includes("?") ? props.title : part}
      </a>
    ) : (
      part
    );
  });
}
function safeLink(raw: string) {
  const url = destination(raw);
  if (url)
    return {
      href: url.href,
      title: url.hostname,
      target: "_blank",
      rel: "noopener noreferrer nofollow",
      referrerPolicy: "no-referrer" as const,
    };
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
    inAnchor = false,
  ): ReactNode {
    if (--budget < 0 || depth > 50) {
      budget = -1;
      return null;
    }
    if (n.type === "text") {
      if (n.data.trim()) readable = true;
      return !n.data.includes("://")
        ? n.data
        : inAnchor
          ? n.data.replace(
              /https?:\/\/[^\s<>"]+/gi,
              (raw) => destination(raw)?.hostname || "[link]",
            )
          : plainLayout(n.data);
    }
    if (n.type !== "tag" || omit.has(n.name)) return null;
    const a = n.attribs;
    if (hiddenMail(a)) return null;
    if (n.name === "img")
      return a.alt
        ? "[" + a.alt.replace(/https?:\/\/\S+/gi, "[link]").slice(0, 160) + "]"
        : null;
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
    const children = n.children.map((child, i) =>
      render(child, i, depth + 1, inAnchor || tag === "a"),
    );
    if (tag === "table")
      return (
        <div
          key={key}
          className="mx-table"
          tabIndex={0}
          role="region"
          aria-label="Email table"
        >
          {createElement(tag, props, children)}
        </div>
      );
    if (tag === "a" && props.title && String(children) !== props.title)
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

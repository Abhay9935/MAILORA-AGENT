import { Parser } from "htmlparser2";

export function hiddenMail(a: Record<string, string>) {
  return (
    "hidden" in a ||
    a["aria-hidden"] === "true" ||
    /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|mso-hide\s*:\s*all|(?:opacity|font-size|max-height)\s*:\s*0(?:px|em|%)?(?:\s*!important)?\s*(?:;|$))/i.test(
      (a.style || "").replace(/\/\*[\s\S]*?\*\//g, ""),
    )
  );
}
export function destination(raw: string) {
  try {
    const u = new URL(raw);
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password) return u;
  } catch {
    /* Non-web links remain text. */
  }
}

const blocks = new Set(
  "p div br li tr h1 h2 h3 h4 section blockquote hr".split(" "),
);
const skip = new Set(
  "head style script noscript template svg math iframe object form textarea select button".split(
    " ",
  ),
);
export function htmlText(markup: string) {
  let text = "",
    hidden = 0,
    quoted = 0;
  const stack: { hide: boolean; quote: boolean; href?: string }[] = [];
  const parser = new Parser({
    onopentag(name, a) {
      const hide = skip.has(name) || hiddenMail(a);
      const quote =
        name === "blockquote" ||
        /\b(?:gmail_quote|yahoo_quoted|gmail_signature)\b/.test(a.class || "");
      stack.push({ hide, quote, href: name === "a" ? a.href : undefined });
      if (hide) hidden++;
      if (quote) quoted++;
      if (hidden) return;
      if (blocks.has(name) || quote) text += "\n" + (quoted ? "> " : "");
      if (name === "li") text += "- ";
    },
    ontext(value) {
      if (!hidden) text += value.replace(/\s+/g, " ");
    },
    onclosetag(name) {
      const entry = stack.pop();
      if (!entry) return;
      if (entry.quote) quoted--;
      if (!hidden) {
        const link = entry.href;
        if (link && /^https?:\/\/[^\s<>]+$/i.test(link) && !text.endsWith(link))
          text += " <" + link + "> ";
        if (name === "td" || name === "th") text += " ";
        if ((blocks.has(name) && name !== "br") || entry.quote)
          text += "\n" + (quoted ? "> " : "");
      }
      if (entry.hide) hidden--;
    },
  });
  parser.end(markup);
  return text.replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{3,}/g, "\n\n");
}
export const marketing =
  /\b(?:unsubscribe|manage (?:your )?(?:email )?preferences|opt out|view (?:this )?(?:email )?in (?:your )?browser|shop now|buy now|subscribe now|read more|follow us|special offer|claim your discount)\b/i;
export const assignment =
  /\b(?:complete|submit|finish|upload|sign|review|return|accept|verify|fill (?:out|in)|activate|register for|start)\b.{0,90}\b(?:assignment|onboarding|profile|project|training|exercise|task|form|course|module|application|invitation|account|survey|documents?|identity|report|assessment|registration)\b|(?:assignment|training|task|form|module) (?:is )?due\b|(?:पूरा करें|जमा करें)/i;
export const directRequest =
  /^(?:(?:hi|hello|dear)\b[^,]{0,40},\s*)?(?:(?:please|kindly|could you|would you|can you|can we|will you|you (?:must|need to)|we need you to|i need you to)\b|(?:send|submit|approve|confirm|share|review|check|complete|deliver|upload|provide|reply|let me know)\b)|\b(?:batao|bhejo|karo|kijiye|por favor|veuillez)\b|कृपया|भेजें|बताएं/i;
export function mailContent(input: string, keepSignature = false) {
  const raw =
    /<(?:html|div|p|img|button|section|article|form|template|svg|em|strong|table|span|a|style|script|blockquote|br|li|h[1-6])(?:\s|\/?>)/i.test(
      input,
    )
      ? htmlText(input)
      : input;
  const parts: { text: string; links: string[] }[] = [];
  const seen = new Map<string, string[]>();
  // Outlook includes an unquoted header block after the current message.
  const current = raw.split(
    /\r?\n(?:_{4,}\s*)?From:[^\n]*\r?\nSent:[^\n]*\r?\nTo:[^\n]*\r?\n(?:Cc:[^\n]*\r?\n)?Subject:/i,
    1,
  )[0];
  for (const rawLine of current
    .replace(/<!--[\s\S]*?-->/g, "")
    .split(/\r?\n/)) {
    let line = rawLine.trim().replace(/[\u200b\u200e\u200f\ufeff]/g, "");
    if (
      /^(?:on .{1,400} wrote:|--+\s*(?:original|forwarded) message\s*--+|begin forwarded message:|--\s*$|le .{1,300} a écrit\s*:|el .{1,300} escribió:)/i.test(
        line,
      )
    )
      break;
    if (
      !line ||
      line.startsWith(">") ||
      /^(?:sent from my |get outlook for |confidentiality notice|this (?:e-?mail|message) (?:and .* )?is confidential|you(?:'re| are) receiving this|©|all rights reserved)/i.test(
        line,
      )
    )
      continue;
    if (!/^(?:please|can you|could you)\s+(?:help|unsubscribe)/i.test(line))
      line = line.replace(
        /\s+(?:unsubscribe|manage (?:your )?preferences|opt out)\b.*$/i,
        "",
      );
    const links: string[] = [];
    line = line
      .replace(/\[([^\]\n]{1,180})\]\((https?:\/\/[^)\s]+)\)/gi, "$1 <$2>")
      .replace(/<?https?:\/\/[^\s<>"]+>?/gi, (s) => {
        const raw = s.replace(/^<|>$/g, "");
        const url = destination(
          s.endsWith(">") ? raw : raw.replace(/[.,;!]+$/, ""),
        );
        if (url && !/unsubscribe|opt[-_]?out/i.test(url.pathname))
          links.push(url.href);
        return " ";
      })
      .replace(/(?:^|\s)[?&]?(?:utm_\w+|tracking|token|ref)=[^\s]+/gi, " ")
      .replace(/\*\*|__|^#{1,6}\s+|^[-•*]\s+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!line || /^[.:|→-]+$/.test(line)) {
      if (links.length && parts.length) parts.at(-1)!.links.push(...links);
      continue;
    }
    if (
      marketing.test(line) &&
      !assignment.test(line) &&
      !/^(?:please|could you|can you)\b.*\b(?:send|confirm|submit|complete|review)\b/i.test(
        line,
      )
    ) {
      line = line.split(marketing)[0].trim();
      if (!line || line.length < 12 || /^please$/i.test(line)) continue;
    }
    const previous = seen.get(line);
    if (previous) {
      if (!previous.length) previous.push(...links);
      continue;
    }
    seen.set(line, links);
    parts.push({ text: line, links });
  }
  const end = parts.findIndex(
    (p, i) =>
      i > 0 &&
      parts.length - i <= 4 &&
      /^(?:thanks|thank you|regards|kind regards|best(?: regards)?|sincerely|cheers|सादर)[,!]?$/i.test(
        p.text,
      ) &&
      parts
        .slice(i + 1)
        .every(
          (x) =>
            !directRequest.test(x.text) &&
            !/[?？]|\b(?:deadline|due|approved|cancelled)\b/i.test(x.text),
        ),
  );
  if (!keepSignature && end >= 0) parts.length = end;
  return { parts, text: parts.map((p) => p.text).join("\n") };
}

export const dueContext =
  /\b(?:deadlines?|due(?! to\b)|no later than|must .{0,60} by|submit by|(?:please |kindly )?(?:send|submit|return|complete|finish|provide|deliver|respond|upload|confirm|approve|pay|review|apply|register)\b.{0,90}\b(?:before|by))\b|तक (?:जमा|भेज)/i;

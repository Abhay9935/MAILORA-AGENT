import { formattedMail } from "../formattedMail";
import { Parser } from "htmlparser2";
import { z } from "zod";

export function base64(data: Uint8Array) {
  let raw = "";
  for (let i = 0; i < data.length; i += 8192)
    raw += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(raw);
}
export function url64(data: Uint8Array) {
  return base64(data)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export function decode64(value: string) {
  return Uint8Array.from(
    atob(value.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
}
export function encode(text: string) {
  return base64(new TextEncoder().encode(text));
}
export type Part = {
  mimeType: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: Part[];
};
export function header(p: Part, name: string) {
  return (
    p.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())
      ?.value || ""
  );
}
function htmlText(markup: string) {
  let text = "",
    hidden = 0;
  const hiddenTags = new Set([
    "head",
    "style",
    "script",
    "noscript",
    "template",
    "svg",
  ]);
  const blocks = new Set([
    "p",
    "div",
    "br",
    "li",
    "tr",
    "h1",
    "h2",
    "h3",
    "section",
    "blockquote",
  ]);
  const links: string[] = [];
  const parser = new Parser({
    onopentag(name, attrs) {
      if (hiddenTags.has(name)) hidden++;
      if (hidden) return;
      if (blocks.has(name)) text += "\n";
      if (name === "li") text += "- ";
      if (name === "a") links.push(attrs.href || "");
    },
    ontext(value) {
      if (!hidden) text += value.replace(/\s+/g, " ");
    },
    onclosetag(name) {
      if (hiddenTags.has(name)) {
        hidden--;
        return;
      }
      if (hidden) return;
      if (name === "a") {
        const link = links.pop();
        if (link && /^https?:\/\/[^\s<>]+$/i.test(link) && !text.endsWith(link))
          text += " <" + link + "> ";
      }
      if (name === "td") text += " ";
      if (blocks.has(name) && name !== "br") text += "\n";
    },
  });
  parser.end(markup);
  return text.replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{3,}/g, "\n\n");
}
// Only the open reader may request markup. Keep the inbox, search and AI
// text-only, including messages cached before layout support.
export function originalLayout(part: Part, depth = 0): string | null {
  if (
    depth > 10 ||
    part.filename ||
    /^attachment/i.test(header(part, "Content-Disposition"))
  )
    return null;
  const type = part.mimeType?.toLowerCase();
  if (
    type === "text/html" &&
    part.body?.data &&
    part.body.data.length <= 330000
  ) {
    const charset = /charset=["']?([^"' ;]+)/i.exec(
      header(part, "Content-Type"),
    )?.[1];
    try {
      return new TextDecoder(charset || "utf-8").decode(
        decode64(part.body.data),
      );
    } catch {
      return null;
    }
  }
  if (!type?.startsWith("multipart/")) return null;
  const children = part.parts || [];
  if (type === "multipart/related")
    return children[0] ? originalLayout(children[0], depth + 1) : null;
  for (const child of children) {
    const html = originalLayout(child, depth + 1);
    if (html) return html;
  }
  return null;
}
export function readBody(part: Part) {
  const attachments: {
    id: string;
    name: string;
    type: string;
    size: number;
  }[] = [];
  let plain = "",
    html = "";
  function visit(p: Part, depth: number) {
    if (depth > 10) return;
    if (p.body?.attachmentId)
      attachments.push({
        id: p.body.attachmentId,
        name: p.filename || "attachment",
        type: p.mimeType,
        size: p.body.size || 0,
      });
    else if (
      !p.filename &&
      p.body?.data &&
      ["text/plain", "text/html"].includes(p.mimeType)
    ) {
      const text = new TextDecoder().decode(decode64(p.body.data));
      if (p.mimeType === "text/plain") plain += text + "\n";
      else html += text + "\n";
    }
    p.parts?.forEach((child) => visit(child, depth + 1));
  }
  visit(part, 0);
  // Never emit active HTML. Consumers render this value as text.
  return {
    hasLayout: Boolean(html),
    body: (plain.trim() || htmlText(html)).trim().slice(0, 50000),
    attachments,
  };
}
const recipients = z
  .string()
  .max(900)
  .refine(
    (v) =>
      !v || v.split(",").every((s) => z.email().safeParse(s.trim()).success),
  )
  .refine((v) => !/[\r\n]/.test(v));
export const mailSchema = z.object({
  remindDays: z.number().int().min(0).max(30).optional(),
  to: recipients.refine((v) => v.length > 0),
  cc: recipients.optional(),
  bcc: recipients.optional(),
  subject: z
    .string()
    .max(180)
    .regex(/^[^\r\n]*$/),
  body: z.string().max(100000),
  html: z.string().max(200000).optional(),
  threadId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
  attachments: z
    .array(
      z.object({
        name: z.string().regex(/^[a-zA-Z0-9 _.-]{1,100}$/),
        data: z.string().max(1300000).base64(),
      }),
    )
    .max(3)
    .optional(),
});
export function mime(
  input: unknown,
  from: string,
  replyId?: string,
  automatic = false,
) {
  const m = mailSchema.parse(input);
  const boundary = crypto.randomUUID();
  const rich = m.html ? formattedMail(m.html) : null;
  const alternative = crypto.randomUUID();
  const headers = [
    ...(automatic
      ? ["Auto-Submitted: auto-replied", "X-Auto-Response-Suppress: All"]
      : []),
    "From: " + z.email().parse(from),
    "To: " + m.to,
    ...(m.cc ? ["Cc: " + m.cc] : []),
    ...(m.bcc ? ["Bcc: " + m.bcc] : []),
    "Subject: " +
      (
        Array.from(m.subject)
          .join("")
          .match(/.{1,10}/gu) || []
      )
        .map((s) => "=?UTF-8?B?" + encode(s) + "?=")
        .join("\r\n "),
    ...(replyId && /^<[^<>\s]{1,500}>$/.test(replyId)
      ? ["In-Reply-To: " + replyId, "References: " + replyId]
      : []),
    "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    "",
    "--" + boundary,
    ...(rich
      ? [
          'Content-Type: multipart/alternative; boundary="' + alternative + '"',
          "",
          "--" + alternative,
        ]
      : []),
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encode(rich?.plain ?? m.body).replace(/.{76}/g, "$&\r\n"),
  ];
  if (rich)
    headers.push(
      "--" + alternative,
      "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      encode(rich.html).replace(/.{76}/g, "$&\r\n"),
      "--" + alternative + "--",
      "",
    );
  for (const f of m.attachments || [])
    headers.push(
      "--" + boundary,
      "Content-Type: application/octet-stream",
      'Content-Disposition: attachment; filename="' + f.name + '"',
      "Content-Transfer-Encoding: base64",
      "",
      f.data.replace(/.{76}/g, "$&\r\n"),
    );
  headers.push("--" + boundary + "--", "");
  return {
    raw: url64(new TextEncoder().encode(headers.join("\r\n"))),
    threadId: m.threadId,
  };
}

// Accept only a single, visible list address and a conventional subject.
// Never execute URLs, additional recipients, or arbitrary sender-provided text.
export function unsubscribeAddress(p: Part) {
  const value = header(p, "List-Unsubscribe");
  const match = /<mailto:([^?<>\s]+)(?:\?subject=unsubscribe)?>/i.exec(value);
  if (!match || !z.email().safeParse(match[1]).success || match[1].length > 254)
    return;
  return match[1];
}

import { alternatives } from "./mailFormatting";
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
    body: (plain || html.replace(/<[^<>]{0,2000}>/g, " ").replace(/\s+/g, " "))
      .trim()
      .slice(0, 50000),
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
  to: recipients.refine((v) => v.length > 0),
  cc: recipients.optional(),
  bcc: recipients.optional(),
  subject: z
    .string()
    .max(180)
    .regex(/^[^\r\n]*$/),
  body: z.string().max(100000),
  rich: z.boolean().optional(),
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
  deliveryMessageId?: string,
) {
  const m = mailSchema.parse(input);
  const boundary = crypto.randomUUID();
  const headers = [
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
    ...(deliveryMessageId === undefined
      ? []
      : [
          "Message-ID: " +
            z
              .string()
              .regex(/^<mailos\.[A-Za-z0-9._-]{1,120}@mailos\.invalid>$/)
              .parse(deliveryMessageId),
        ]),
    "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    "",
    "--" + boundary,
  ];
  const part = (type: string, content: string) =>
    headers.push(
      "Content-Type: " + type + "; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      encode(content).replace(/.{76}/g, "$&\r\n"),
    );
  if (m.rich) {
    const nested = crypto.randomUUID();
    const { plain, html } = alternatives(m.body);
    headers.push(
      'Content-Type: multipart/alternative; boundary="' + nested + '"',
      "",
      "--" + nested,
    );
    part("text/plain", plain);
    headers.push("--" + nested);
    part("text/html", html);
    headers.push("--" + nested + "--");
  } else part("text/plain", m.body);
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

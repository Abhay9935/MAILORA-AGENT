import { Fragment, type ReactNode } from "react";
import { mailLink, mailSections } from "../api/mailFormatting";

function linked(text: string) {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const match of text.matchAll(/(?:^|[\s<(\[])(https:\/\/[^\s<>"']+)/gi)) {
    if (match[1].length > 2048) continue;
    if (parts.length >= 200) break;
    const offset = match.index + match[0].length - match[1].length;
    // In HTML-derived <URL> forms the brackets delimit the exact address.
    const raw =
      text[offset - 1] === "<"
        ? match[1]
        : match[1].replace(/[.,!?;)\]]+$/, "");
    const href = mailLink(raw);
    if (!href) continue;
    parts.push(
      text.slice(from, offset),
      <a
        key={offset}
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        referrerPolicy="no-referrer"
        onClick={(event) => {
          if (
            !confirm("This external site may track visits. Open " + href + "?")
          )
            event.preventDefault();
        }}
      >
        <bdi dir="ltr">{href}</bdi>
      </a>,
    );
    from = offset + raw.length;
  }
  parts.push(text.slice(from));
  return parts;
}

export function MailBody({ text }: { text: string }) {
  return (
    <div className="mx-body">
      {mailSections(text || "No readable text.").map(({ quoted, lines }, i) => {
        const content = linked(lines.join("\n"));
        return quoted ? (
          <details key={i} className="mx-quote">
            <summary>
              Quoted text ({lines.length}{" "}
              {lines.length === 1 ? "line" : "lines"})
            </summary>
            <div>{content}</div>
          </details>
        ) : (
          <Fragment key={i}>{content}</Fragment>
        );
      })}
    </div>
  );
}

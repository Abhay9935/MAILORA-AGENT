import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { useState, memo } from "react";
import { ExternalLink, Square, SquareCheck } from "lucide-react";
import { formattedText } from "../mailText";

export default memo(function MailBody({ body }: { body: string }) {
  const [original, toggle] = useState(false);
  const clean = formattedText(body);
  return (
    <>
      <div className={original ? "mx-body" : "mx-body mx-prose"}>
        {original ? (
          body
        ) : (
          <Markdown
            remarkPlugins={[gfm]}
            components={{
              img: ({ alt }) =>
                alt ? "[Image: " + alt + "]" : "[Image blocked]",
              a: ({ href, children }) => {
                if (!href || !/^https?:\/\//i.test(href))
                  return <span>{children}</span>;
                let url: URL;
                try {
                  url = new URL(href);
                } catch {
                  return <span>{children}</span>;
                }
                if (url.username || url.password)
                  return <span>{children}</span>;
                const raw = String(children);
                const label = /^https?:\/\//i.test(raw)
                  ? url.hostname
                  : children;
                return (
                  <a
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    referrerPolicy="no-referrer"
                    href={url.href}
                  >
                    {label}
                    {label === children && raw !== url.hostname
                      ? " (" + url.hostname + ")"
                      : ""}{" "}
                    <ExternalLink
                      aria-hidden="true"
                      size={14}
                      className="inline-block align-text-bottom"
                    />
                  </a>
                );
              },
              input: ({ checked }) => (
                <>
                  {checked ? (
                    <SquareCheck
                      className="inline-block"
                      size={16}
                      aria-hidden="true"
                    />
                  ) : (
                    <Square
                      className="inline-block"
                      size={16}
                      aria-hidden="true"
                    />
                  )}
                  <span className="sr-only">
                    {checked ? "Checked" : "Unchecked"}
                  </span>{" "}
                </>
              ),
            }}
          >
            {clean || "No readable text."}
          </Markdown>
        )}
      </div>
      {body && (
        <button className="mx-original" onClick={() => toggle(!original)}>
          {original ? "Show formatted message" : "Show original text"}
        </button>
      )}
    </>
  );
});

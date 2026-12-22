import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { useState, memo } from "react";
import { readable } from "../mailText";

export default memo(function MailBody({ body }: { body: string }) {
  const [original, toggle] = useState(false);
  const clean = readable(body);
  return (
    <>
      <div className="mx-body">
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
                    ↗
                  </a>
                );
              },
              input: ({ checked }) => <span>{checked ? "☑ " : "☐ "}</span>,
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

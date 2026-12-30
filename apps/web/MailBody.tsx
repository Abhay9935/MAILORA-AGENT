import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { useQuery } from "@tanstack/react-query";
import { api } from "./shared";
import { emailLayout, plainLayout } from "./EmailLayout";
import { useState, memo, useMemo, useRef, useEffect } from "react";
import { ExternalLink, Square, SquareCheck } from "lucide-react";
import { formattedText } from "../mailText";

export default memo(function MailBody({
  body,
  message,
  hasLayout,
}: {
  body: string;
  message: string;
  hasLayout?: boolean;
}) {
  const reader = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const details = reader.current?.closest("details");
    const update = () => setVisible(details?.open ?? true);
    update();
    details?.addEventListener("toggle", update);
    return () => details?.removeEventListener("toggle", update);
  }, [message]);
  const layout = useQuery({
    queryKey: [
      "/google/layout",
      sessionStorage.getItem("currentWorkspace"),
      message,
    ],
    enabled: visible && hasLayout !== false,
    queryFn: ({ signal }) =>
      api<{ html: string | null }>(
        "/google/layout/" + encodeURIComponent(message),
        undefined,
        signal,
      ),
    retry: false,
    staleTime: "static",
    refetchInterval: false,
    gcTime: 300000,
    refetchOnWindowFocus: false,
  });
  const rich = useMemo(
    () => (layout.data?.html ? emailLayout(layout.data.html) : null),
    [layout.data],
  );

  const [original, toggle] = useState(false);
  const plain = hasLayout === false || layout.data?.html === null;
  const clean = plain ? body : formattedText(body);
  return (
    <>
      <div
        ref={reader}
        dir="auto"
        className={
          original || plain
            ? "mx-body"
            : rich
              ? "mx-layout"
              : "mx-body mx-prose"
        }
      >
        {original ? (
          body
        ) : plain ? (
          body ? (
            plainLayout(body)
          ) : (
            "No readable text."
          )
        ) : rich ? (
          rich
        ) : (
          <Markdown
            remarkPlugins={[gfm]}
            components={{
              table: ({ children }) => (
                <div
                  className="mx-table"
                  tabIndex={0}
                  role="region"
                  aria-label="Email table"
                >
                  <table>{children}</table>
                </div>
              ),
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
      {layout.isError && !original && (
        <div className="mx-row">
          <small role="status">
            Couldn’t load the email layout. Showing saved text.
          </small>
          <button
            type="button"
            disabled={layout.isFetching}
            onClick={() => void layout.refetch()}
          >
            Retry layout
          </button>
        </div>
      )}
      {body && (!plain || /https?:\/\//i.test(body)) && (
        <button className="mx-original" onClick={() => toggle(!original)}>
          {original ? "Show formatted message" : "Show original text"}
        </button>
      )}
    </>
  );
});

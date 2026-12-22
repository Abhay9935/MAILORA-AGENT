import { useState } from "react";
import { asks, lines, points, changes, facts, type Source } from "../decision";
export function Proof({ m }: { m: Source }) {
  return (
    <button
      type="button"
      className="underline"
      onClick={() => {
        const node = document.getElementById(
          "original-" + m.id,
        ) as HTMLDetailsElement | null;
        if (node) {
          node.open = true;
          node.querySelector("summary")?.focus();
          node.scrollIntoView({ block: "start" });
        }
      }}
    >
      Show original · {m.from} · {new Date(m.date).toLocaleString()}
    </button>
  );
}
export function Decision({
  thread,
  current,
  previews,
  pick,
}: {
  thread: Source[];
  current: Source;
  previews: Record<string, string>;
  pick?: string;
}) {
  const [single, select] = useState(false);
  const m = single ? current : thread[thread.length - 1];
  const rows = lines(m),
    chosen = points(rows),
    own = m.labels.includes("SENT");
  const previous = thread.at(-2);
  const files = m.attachments ?? [];
  const fileRows = files.map((f) => ({
    name: f.name,
    rows: facts(previews[m.id + ":" + f.id] || ""),
  }));
  const unreadable =
    /-----BEGIN PGP MESSAGE-----|^Content-Type: application\/pkcs7-mime/i.test(
      m.body,
    );
  const active =
    asks(m).length > 0 ||
    fileRows.some((f) =>
      f.rows.some(
        (x) => x.tags.includes("Question") || x.tags.includes("Request"),
      ),
    );
  const quote = (x: (typeof rows)[number], i: number) => (
    <p key={i}>
      <strong>{x.tags.join(" · ") || "Key point"}</strong> “
      {x.quote.length > 320 ? x.quote.slice(0, 320) + "…" : x.quote}”
    </p>
  );
  return (
    <section
      className="card my-3 grid gap-2 break-words"
      aria-label="Decision summary"
    >
      <small>
        {pick && !single
          ? "On-device AI · Selected source line"
          : "Key lines from the email · Local rules"}{" "}
        · Loaded mail only
      </small>
      {thread.length > 1 && (
        <button className="btn" onClick={() => select(!single)}>
          {single ? "Summarize loaded thread" : "Show just this message"}
        </button>
      )}
      <strong>
        {single ? "Selected message" : "Latest"} · {m.subject || "No subject"}
      </strong>
      <Proof m={m} />
      {unreadable || !rows.length ? (
        <p>
          No readable message text. Check the original or preview a file, then
          try again.
        </p>
      ) : (
        <>
          {!single && previous && changes(previous, m).length > 0 && (
            <p>
              Compare with previous wording · {changes(previous, m).join(", ")}.
              Check the timeline before relying on older details.
            </p>
          )}
          {pick &&
            !single &&
            !chosen.slice(0, 3).some((x) => x.quote === pick) && (
              <p>“{pick}”</p>
            )}
          {chosen.slice(0, 3).map(quote)}
          {chosen.length > 3 && (
            <details>
              <summary>More details ({chosen.length - 3})</summary>
              {chosen.slice(3, 23).map(quote)}
              {chosen.length > 23 && "Open the original for the rest."}
            </details>
          )}
          {own ? (
            <p>This is your sent message. Check for a reply.</p>
          ) : active ? (
            <p>Suggested next step · Review the request and draft an answer.</p>
          ) : (
            <p>
              {/no (action|reply|response) (needed|required)/i.test(m.body)
                ? "No action needed from you."
                : "No explicit request found. Check the original for context."}
            </p>
          )}
          {rows.some((x) => x.tags.includes("Uncertain")) && (
            <p>
              Some details are not confirmed in the mail. Ask for clarification.
            </p>
          )}
        </>
      )}
      {fileRows.map((f, i) => (
        <div key={i}>
          <strong>{f.name}</strong>
          {f.rows.length ? (
            <>
              {" · Preview text only"}
              {points(f.rows).slice(0, 3).map(quote)}
            </>
          ) : (
            " · Not summarized. Open a supported preview below."
          )}
        </div>
      ))}
      {!single && previous && (
        <details>
          <summary>
            Earlier messages · historical details only ({thread.length - 1})
          </summary>
          {thread.slice(0, -1).map((row, i) => (
            <div key={row.id} className="my-3">
              <Proof m={row} />
              {points(lines(row)).slice(0, 2).map(quote)}
              {row.attachments?.length ? (
                <p>Open this message to review its attachments.</p>
              ) : null}
              <small>
                Next message ·{" "}
                {changes(row, thread[i + 1]).join(", ") || "compare wording"}
              </small>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

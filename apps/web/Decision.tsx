import { Brief, useComposer } from "./Brief";
import { useState } from "react";
import {
  lines,
  points,
  changes,
  facts,
  orderedThread,
  latestSubstantive,
  isAcknowledgement,
  type Source,
} from "../decision";

import { Proof } from "./Proof";
export { Proof };
export function Decision({
  thread,
  current,
  previews,
  paused,
}: {
  thread: Source[];
  current: Source;
  previews: Record<string, string>;
  paused: boolean;
}) {
  const [single, select] = useState(false);
  const chronological = orderedThread(thread);
  const m = single ? current : chronological.at(-1) || current;
  const rows = lines(m);

  const own = m.labels.includes("SENT");
  const previous = chronological.at(-2);
  const previousUpdate = latestSubstantive(chronological.slice(0, -1));
  const revised =
    !single && previousUpdate && !isAcknowledgement(m)
      ? changes(previousUpdate, m)
      : [];
  const earlierUpdate =
    !single && isAcknowledgement(m)
      ? latestSubstantive(chronological)
      : undefined;
  const context =
    earlierUpdate && earlierUpdate.id !== m.id ? earlierUpdate : undefined;
  const composer = useComposer(context || m, paused);
  const files = m.attachments ?? [];
  const fileRows = files.map((f) => ({
    name: f.name,
    rows: facts(previews[m.id + ":" + f.id] || ""),
  }));
  const unreadable =
    /-----BEGIN PGP MESSAGE-----|^Content-Type: application\/pkcs7-mime/i.test(
      m.body,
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
      {thread.length > 1 && (
        <button className="btn" onClick={() => select(!single)}>
          {single ? "Summarize loaded thread" : "Show just this message"}
        </button>
      )}
      <strong>
        {single ? "Selected message" : "Latest"} · {m.subject || "No subject"}
      </strong>

      {unreadable || !rows.length ? (
        <p>
          No readable message text. Check the original or preview a file, then
          try again.
        </p>
      ) : (
        <>
          {revised.length > 0 && previousUpdate && (
            <p>
              Compare with earlier substantive wording · {revised.join(", ")}.
              Check the earlier source before relying on older details.
              <br />
              <Proof m={previousUpdate} />
            </p>
          )}
          {!context && <Brief m={m} composer={composer} />}
          {rows.some((x) => x.tags.includes("Untrusted instruction")) && (
            <p role="alert">
              Possible instructions in this email were excluded from key points.
              Review the original safely.
            </p>
          )}
          {own && <p>This is your sent message. Check for a reply.</p>}
        </>
      )}
      {context && (
        <div className="my-2">
          <strong>Most recent substantive update</strong>
          <p>
            The newest message adds no clear details. This earlier wording is
            context, not confirmation that an action is still due.
          </p>
          <Brief m={context} composer={composer} historical />
        </div>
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
          {chronological.slice(0, -1).map((row, i) => (
            <div key={row.id} className="my-3">
              <Proof m={row} />
              {points(lines(row)).slice(0, 2).map(quote)}
              {row.attachments?.length ? (
                <p>Open this message to review its attachments.</p>
              ) : null}
              <small>
                Next message ·{" "}
                {changes(row, chronological[i + 1]).join(", ") ||
                  "compare wording"}
              </small>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

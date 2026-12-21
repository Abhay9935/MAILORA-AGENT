import { useMutation } from "@tanstack/react-query";
import { api, refresh } from "./shared";
import type { EngineSnapshot } from "../api/enginePolicy";

type Entry = {
  id: string;
  from: string;
  date: number;
  body: string;
  labels: string[];
};
export function highlights(messages: Entry[]) {
  return messages.slice(-4).map((m) => {
    const lines = m.body
      .slice(0, 5000)
      .split(/\r?\n/)
      .filter((line) => !line.startsWith(">"))
      .join(" ")
      .replace(/\s+/g, " ")
      .split(/(?<=[.!?]) /)
      .filter(Boolean);
    const lead =
      lines.find((line) =>
        /\b(?:please|due|deadline|review|action|confirm|schedule)\b|\?/i.test(
          line,
        ),
      ) ||
      lines[0] ||
      "No readable text.";
    return { ...m, lead: lead.slice(0, 210) + (lead.length > 210 ? "…" : "") };
  });
}
export default function MailBrief({
  thread,
  message,
  engine,
  insert,
}: {
  thread: Entry[];
  message: Entry;
  engine?: EngineSnapshot;
  insert: (text: string) => void;
}) {
  const events =
    engine?.activity.filter((e) => thread.some((m) => m.id === e.source)) || [];
  const suggest = useMutation({
    mutationFn: () =>
      api<{ state: string; answer?: string }>("/ai/ask", {
        question: "Prepare a brief, polite reply for my review.",
        mode: "local",
        replyTo: message.id,
      }),
    onSuccess: () => void refresh(),
  });
  return (
    <details className="mx-entry">
      <summary>Conversation highlights · {thread.length}</summary>
      <small>Key sentences from the latest four messages</small>
      {highlights(thread).map((m) => (
        <p key={m.id}>
          <strong>{m.from}</strong>
          <br />
          {m.lead}
        </p>
      ))}
      {events.length > 0 && (
        <details>
          <summary>Agent actions · {events.length}</summary>
          {events.map((e, i) => (
            <p key={i}>
              {new Date(e.at).toLocaleString()} · {e.agent} · {e.action} ·{" "}
              {e.result}
              <br />
              {e.reason}
            </p>
          ))}
        </details>
      )}
      {!message.labels.some((l) =>
        ["SENT", "SPAM", "DRAFT", "TRASH"].includes(l),
      ) && (
        <>
          <small>
            Request a reply from your paired companion using a message excerpt
            and preferences. Without pairing, MailOS offers a template.
          </small>
          <div>
            <button
              className="btn"
              disabled={suggest.isPending}
              onClick={() => suggest.mutate()}
            >
              Suggest a reply
            </button>
          </div>
          {suggest.error && <p role="alert">{suggest.error.message}</p>}
          {suggest.data &&
            (suggest.data.state === "queued" ? (
              <p>
                Queued locally.{" "}
                <a href="#AI%20Assistant">Review in AI Assistant →</a>
              </p>
            ) : (
              suggest.data.answer && (
                <>
                  <p>Template · review carefully</p>
                  <div className="mx-body">{suggest.data.answer}</div>
                  <button onClick={() => insert(suggest.data!.answer!)}>
                    Edit in composer
                  </button>
                </>
              )
            ))}
        </>
      )}
    </details>
  );
}

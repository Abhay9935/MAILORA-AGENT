import Negotiation from "./Negotiation";
import { defaults, wrapReply, tones, type ReplyStyle } from "../replyStyle";
import { currentText, keyLines, replyTemplate } from "../inboxAnswers";
import { generate } from "./device";
import { api, refresh, useData } from "./shared";
import { useState } from "react";

// No remote model or tools. Show drafts only in the normal review flow.
export function highlights(body: string) {
  return keyLines(body, "summary", 3);
}
export default function MessageHelp({
  sender,
  body,
  subject,
  draft,
}: {
  sender: string;
  body: string;
  subject: string;
  draft: (s: string) => void;
}) {
  const [text, show] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState(false);
  const [note, setNote] = useState("");
  const style = useData<ReplyStyle>("/reply-style").data || defaults;
  const [override, setTone] = useState<ReplyStyle["tone"]>();
  const tone = override || style.tone;
  const [task, setTask] = useState("");
  const [due, setDue] = useState("");
  const [feedback, status] = useState("");
  async function run(isReply: boolean) {
    setBusy(true);
    setReply(isReply);
    show("");
    setNote("");
    try {
      const result = await generate(
        isReply
          ? "Draft a " +
              tone.toLowerCase() +
              " reply under 100 words. Body only, no subject, greeting, closing or signature. Address the sender’s question without committing to dates or approvals."
          : "Summarize the main point, next action and exact deadline if stated. Use three short lines.",
        { subject, body: currentText(body.slice(0, 6000)) },
      );
      if (result) {
        show(isReply ? wrapReply(result, { ...style, tone }, sender) : result);
        setNote("On-device AI · Check before using");
        return;
      }
      const lines = highlights(body);
      if (isReply) {
        show(
          wrapReply(
            replyTemplate(subject, body, tone),
            { ...style, tone },
            sender,
          ),
        );
        setNote("Reply template · On-device AI unavailable");
      } else {
        show(
          lines.join("\n") ||
            "No clear lines in the latest reply. Open the full message.",
        );
        setNote("Key lines from the email · On-device AI unavailable");
      }
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    try {
      const time = new Date(due).getTime();
      if (!Number.isFinite(time) || time <= Date.now())
        throw Error("Choose a future time.");
      await api("/engine", {
        kind: "task",
        title: task.trim(),
        detail: subject.slice(0, 200),
        due: time,
      });
      setTask("");
      status("Saved in Tasks.");
      await refresh();
    } catch (e) {
      status((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="my-3">
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => run(false)}>
          Summarize
        </button>
        <select
          aria-label="Reply tone"
          value={tone}
          onChange={(e) => setTone(e.target.value as ReplyStyle["tone"])}
        >
          {tones.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <button className="btn" disabled={busy} onClick={() => run(true)}>
          Suggest reply
        </button>
        <button
          className="btn"
          disabled={busy}
          onClick={() => {
            status("");
            setTask(
              (
                "Follow up: " + (subject || highlights(body)[0] || "Email")
              ).slice(0, 200),
            );
          }}
        >
          Follow up
        </button>
      </div>
      <Negotiation draft={draft} />
      {task !== "" && (
        <div className="card grid gap-2">
          <input
            aria-label="Follow-up task"
            maxLength={200}
            value={task}
            onChange={(e) => setTask(e.target.value || " ")}
          />
          <label>
            Remind me on{" "}
            <input
              type="datetime-local"
              value={due}
              onChange={(e) => setDue(e.target.value)}
            />
          </label>
          <button
            className="btn primary"
            disabled={busy || !task.trim() || !due}
            onClick={save}
          >
            Save task
          </button>
          <button
            className="btn"
            onClick={() => {
              setTask("");
              status("");
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {feedback && <p role="status">{feedback}</p>}
      {busy && <p role="status">Working on this device…</p>}
      {text && (
        <div className="card mt-3">
          <small>{note}</small>
          <p className="whitespace-pre-wrap break-words">{text}</p>
          <div className="row">
            {reply && (
              <button className="btn primary" onClick={() => draft(text)}>
                Edit reply
              </button>
            )}
            <button className="btn" onClick={() => show("")}>
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

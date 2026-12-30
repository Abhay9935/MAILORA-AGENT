import { useState } from "react";
import { plan, type Item } from "../api/enginePolicy";
import { useData } from "./shared";

export function ParseRule({
  apply,
}: {
  apply: (subject: string, task: string) => void;
}) {
  const [text, setText] = useState("");
  const parsed =
    /^when (?:the )?subject contains (.{1,200}?),\s*create (?:a )?task (.{1,200})$/i.exec(
      text.trim(),
    );
  return (
    <div className="wk-stack">
      <label>
        Use a sentence (optional)
        <input
          maxLength={460}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="When subject contains review, create task Check PR"
        />
      </label>
      {text &&
        (parsed ? (
          <button
            className="btn"
            type="button"
            onClick={() => {
              apply(parsed[1].trim(), parsed[2].trim());
              setText("");
            }}
          >
            Fill fields for review
          </button>
        ) : (
          <p>
            Use “When subject contains review, create task Check PR” with your
            own keyword and task.
          </p>
        ))}
    </div>
  );
}

export function RulePreview({
  title,
  detail,
  others,
}: {
  title: string;
  detail: string;
  others: Item[];
}) {
  const mail = useData<Parameters<typeof plan>[0][]>("/google/messages");
  const settings = useData<{ mode: string; paused: boolean }>("/settings");
  if (mail.error || settings.error)
    return <p role="status">Preview unavailable. Check your connection.</p>;
  if (!mail.data || !settings.data) return <p>Checking cached messages…</p>;
  const rule: Item = {
    kind: "rule",
    title,
    detail,
    id: "preview",
    state: "active",
    created: 0,
    due: null,
  };
  const eligible = mail.data.filter(
    (m) =>
      m.labels.includes("INBOX") &&
      !m.labels.some((l) => ["SENT", "DRAFT", "TRASH", "SPAM"].includes(l)),
  );
  const matches = eligible.filter((m) =>
    m.subject.toLowerCase().includes(title.toLowerCase()),
  );
  const overlaps = matches.filter((m) =>
    others.some(
      (i) =>
        i.kind === "rule" &&
        i.state === "active" &&
        m.subject.toLowerCase().includes(i.title.toLowerCase()),
    ),
  );
  const decisions = matches.map((m) => plan(m, [rule], settings.data.mode));
  const active = decisions.filter((d) => d.item?.state === "active").length;
  const review = decisions.filter((d) => d.item?.state === "review").length;
  return (
    <aside className="wk-preview">
      {settings.data.paused && (
        <p>
          Agents are paused. This preview shows what would happen after you
          resume.
        </p>
      )}
      <strong>
        {settings.data.mode} preview · {matches.length} of {eligible.length}{" "}
        cached inbox subjects match
      </strong>
      <p>
        Running this rule alone would create {active} tasks and flag {review}{" "}
        items for review. Shadow mode only records proposals. Existing mail will
        not be reprocessed.
      </p>
      {overlaps.length > 0 && (
        <p role="alert">
          {overlaps.length} matches overlap with other active rules. Only the
          first matching rule applies.
        </p>
      )}
    </aside>
  );
}

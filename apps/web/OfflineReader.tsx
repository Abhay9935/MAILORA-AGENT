import { useState } from "react";
import { useData } from "./shared";
import type { ReadingCopy } from "./OfflineVault";

type Message = Omit<ReadingCopy, "saved"> & { labels: string[] };
function Picker({
  copies,
  disabled,
  save,
}: {
  copies: ReadingCopy[];
  disabled: boolean;
  save: (copies: ReadingCopy[]) => void;
}) {
  const { data, error } = useData<Message[]>("/google/messages");
  const [id, select] = useState("");
  const choices = data?.filter(
    (m) =>
      !m.labels.some((label) => ["DRAFT", "SPAM", "TRASH"].includes(label)) &&
      m.body &&
      !copies.some((c) => c.id === m.id),
  );
  const message = choices?.find((m) => m.id === id);
  if (error)
    return <p role="alert">Could not load the primary mailbox cache.</p>;
  if (!choices) return <p role="status">Loading cached mail…</p>;
  if (!choices.length)
    return <p>No more eligible messages in the recent primary cache.</p>;
  return (
    <>
      <label>
        Primary mailbox
        <select
          value={id}
          disabled={disabled}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Choose a cached email</option>
          {choices.map((m) => (
            <option key={m.id} value={m.id}>
              {m.subject || "(no subject)"} · {m.from}
            </option>
          ))}
        </select>
      </label>
      <button
        className="btn"
        type="button"
        disabled={disabled || !message}
        onClick={() => {
          if (!message) return;
          const { id, subject, from, date, body } = message;
          save([
            { id, subject, from, date, body, saved: Date.now() },
            ...copies,
          ]);
        }}
      >
        Save text for offline reading
      </button>
    </>
  );
}
export function OfflineReader({
  copies,
  disabled,
  connected,
  save,
}: {
  copies: ReadingCopy[];
  disabled: boolean;
  connected: boolean;
  save: (copies: ReadingCopy[]) => void;
}) {
  const [expanded, toggle] = useState(false);
  return (
    <details onToggle={(event) => toggle(event.currentTarget.open)}>
      <summary>Offline reading ({copies.length}/10)</summary>
      <p>
        These are encrypted snapshots on this device. They stay after sign-out
        or disconnection until removed. They never refresh automatically. No
        attachments are saved.
      </p>
      {expanded && connected && copies.length < 10 && (
        <Picker copies={copies} disabled={disabled} save={save} />
      )}
      {copies.map((m) => (
        <details key={m.id}>
          <summary>{m.subject || "(no subject)"}</summary>
          <p dir="auto">
            {m.from} · {new Date(m.date).toLocaleString()}
          </p>
          <small>Offline copy saved {new Date(m.saved).toLocaleString()}</small>
          <p dir="auto" className="whitespace-pre-wrap">
            {m.body}
          </p>
          <button
            className="btn"
            disabled={disabled}
            type="button"
            onClick={() => save(copies.filter((c) => c.id !== m.id))}
          >
            Remove offline copy
          </button>
        </details>
      ))}
    </details>
  );
}

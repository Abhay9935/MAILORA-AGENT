import { signalsFor } from "../attention";
import { compact } from "../mailText";
import type { Message, SenderHabit } from "./mailList";

type Props = {
  message: Message;
  current: boolean;
  checked: boolean;
  inbox: boolean;
  habit?: SenderHabit;
  onCheck: (checked: boolean) => void;
  onOpen: () => void;
};

export function MessageRow({
  message,
  current,
  checked,
  inbox,
  habit,
  onCheck,
  onOpen,
}: Props) {
  const { subject, date, from, labels, body } = message;
  const title = subject || "Untitled";
  const sent = labels.includes("SENT");
  const party = sent ? "To " + message.to : from || "Unknown sender";
  const summary = inbox ? signalsFor(message).reasons.join(" · ") : "";
  return (
    <div className="mx-item">
      <label className="mx-select">
        <input
          type="checkbox"
          aria-label={"Select " + title}
          checked={checked}
          onChange={(event) => onCheck(event.target.checked)}
        />
      </label>
      <button aria-current={current} onClick={onOpen}>
        {labels.includes("UNREAD") && <span className="sr-only">Unread</span>}
        <small className="mx-meta">
          <span title={party}>
            {labels.includes("STARRED") ? (
              <>
                <span aria-hidden="true">★ </span>
                <span className="sr-only">Starred </span>
              </>
            ) : (
              ""
            )}
            {party}
          </span>
          <time>{new Date(date).toLocaleDateString()}</time>
        </small>
        <span className="mx-subject" title={title}>
          {labels.includes("UNREAD") ? <strong>{title}</strong> : title}
        </span>
        {habit && (habit.preference || !!habit.count) && (
          <small>
            {[
              habit.preference && "Your priority: " + habit.preference,
              !!habit.count && "Opened " + habit.count + " from this sender",
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        )}
        <small>
          {message.attachments?.length > 0 && (
            <span className="mx-file-count">
              {message.attachments.length === 1
                ? "Attachment"
                : message.attachments.length + " attachments"}{" "}
              ·{" "}
            </span>
          )}
          {summary || compact(body.slice(0, 1000)).slice(0, 180)}
        </small>
      </button>
    </div>
  );
}

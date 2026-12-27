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
  onOpen: (target: HTMLButtonElement) => void;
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
      <button aria-current={current} onClick={(e) => onOpen(e.currentTarget)}>
        {labels.includes("UNREAD") && <span className="sr-only">Unread</span>}
        <small className="mx-meta">
          <span title={from}>
            {labels.includes("STARRED") ? (
              <>
                <span aria-hidden="true">★ </span>
                <span className="sr-only">Starred </span>
              </>
            ) : (
              ""
            )}
            {from}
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
        <small>{summary || compact(body.slice(0, 1000)).slice(0, 180)}</small>
      </button>
    </div>
  );
}

import type { subscriptions } from "../api/subscriptions";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useData, api, refresh } from "./shared";
export default function Subscriptions() {
  const q = useData<ReturnType<typeof subscriptions>>("/subscriptions");
  const [hidden, show] = useState(false);
  const change = useMutation({
    mutationFn: (body: unknown) => api("/subscriptions", body),
    onSuccess: () => refresh(),
  });
  return (
    <section className="home card mb-5">
      <h2>Sender policies</h2>
      <p>
        Counts use your latest 200 cached messages. Mute hides a sender in this
        overview. Block also disables unsubscribe drafts here. Keep protects a
        sender from this archive rule. No rule deletes messages.
      </p>
      <p>
        Auto-archive applies only in Autonomous mode to new, low-risk
        newsletters with a list header. VIP, review-only, starred and important
        mail stays in the inbox.
      </p>
      <label>
        <input
          type="checkbox"
          checked={hidden}
          onChange={(ev) => show(ev.target.checked)}
        />
        Include muted and blocked senders
      </label>
      {(change.error || q.error) && (
        <p role="alert">{(change.error || q.error)?.message}</p>
      )}
      {q.data?.length === 0 && <p>No promotional senders identified.</p>}
      {q.data
        ?.filter((s) => hidden || !["mute", "block"].includes(s.mode))
        .map((s) => (
          <article key={s.email} className="card">
            <h3>{s.email}</h3>
            <p>
              {s.recent} in 30 days · {s.unread} of {s.count} unread{" "}
              {s.count >= 4 && s.unread / s.count >= 0.8
                ? "· Mostly unread"
                : ""}
            </p>
            <div className="row">
              <select
                value={s.mode}
                aria-label={"Rule for " + s.email}
                disabled={change.isPending}
                onChange={(ev) => {
                  const mode = ev.target.value;
                  if (
                    mode !== "archive" ||
                    confirm(
                      "Authorize archiving future eligible newsletters from " +
                        s.email +
                        " in Autonomous mode?",
                    )
                  )
                    change.mutate({ mode, email: s.email });
                }}
              >
                <option value="default">No rule</option>
                <option value="keep">Keep</option>
                <option value="mute">Mute in overview</option>
                <option value="block">Block in overview</option>
                <option value="archive">Auto-archive</option>
              </select>
              {s.recipient && s.mode !== "block" && (
                <button
                  className="btn"
                  onClick={() => {
                    if (
                      confirm(
                        "Review an unsubscribe draft to " +
                          s.recipient +
                          "? A matching domain does not verify the sender.",
                      )
                    )
                      location.hash =
                        "Smart%20Inbox?unsubscribe=" +
                        encodeURIComponent(s.recipient!);
                  }}
                >
                  Review unsubscribe
                </button>
              )}
            </div>
          </article>
        ))}
    </section>
  );
}

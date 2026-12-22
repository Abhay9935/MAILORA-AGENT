import { PersonTone } from "./PersonTone";
import { useState } from "react";
import { defaults, tones, type ReplyStyle } from "../replyStyle";
import { api, useData } from "./shared";
export default function ReplySettings() {
  const learning = useData("/style-learning");
  const query = useData<ReplyStyle>("/reply-style");
  const [edit, set] = useState<ReplyStyle>();
  const [note, notify] = useState("");
  const [busy, lock] = useState(false);
  const value = edit || query.data || defaults;
  function change(fields: Partial<ReplyStyle>) {
    set({ ...value, ...fields });
    notify("");
  }
  async function apply(action: "learn" | "save" | "reset") {
    lock(true);
    notify("");
    try {
      if (action === "learn") {
        const { count, ...suggestion } = await api("/reply-style/suggest", {});
        if (count < 3) {
          notify(
            "Sync at least three sent messages first, or choose your style manually.",
          );
          return;
        }
        change(suggestion);
        notify(
          "Based on " +
            count +
            " cached sent messages. Review and save to apply.",
        );
      } else {
        const data = await api(
          "/reply-style",
          action === "reset" ? defaults : value,
        );
        set(data);
        await query.refetch();
        notify(
          action === "reset"
            ? "Defaults restored."
            : "Reply preferences saved.",
        );
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="card grid gap-3">
      <h2>My reply style</h2>
      <PersonTone />
      <p>
        Choose how suggested replies start and end. Mailora can suggest a tone
        and common phrases from up to 20 recent sent messages in your cache. No
        training or external AI service is used.
      </p>
      <div>
        <p>
          Optional daily suggestions use recent sent mail. Review changes before
          saving. Stopping clears the suggestion. Restore defaults to remove
          saved phrases.
        </p>
        <button
          className="btn"
          disabled={busy || !learning.data}
          onClick={async () => {
            lock(true);
            try {
              await api("/style-learning", {
                enabled: !learning.data?.enabled,
              });
              await learning.refetch();
              set(undefined);
              notify("");
            } catch (e) {
              notify((e as Error).message);
            } finally {
              lock(false);
            }
          }}
        >
          {learning.data?.enabled
            ? "Stop and delete suggestions"
            : "Enable daily suggestions"}
        </button>
        {learning.data?.enabled &&
          (learning.data.suggestion?.count >= 3 ? (
            <button
              className="btn"
              onClick={() => {
                const { count, ...fields } = learning.data.suggestion;
                change(fields);
                notify("Review the suggested phrases below, then save.");
              }}
            >
              Review suggestion from {learning.data.suggestion.count} messages
            </button>
          ) : (
            <p>Waiting for the daily check and at least three sent messages.</p>
          ))}
      </div>
      <fieldset className="grid gap-3" disabled={busy || !query.data}>
        <div className="row">
          <button className="btn" onClick={() => apply("learn")}>
            Suggest from sent mail
          </button>
        </div>
        <label>
          Default tone{" "}
          <select
            value={value.tone}
            onChange={(e) =>
              change({ tone: e.target.value as ReplyStyle["tone"] })
            }
          >
            {tones.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          {(["greeting", "closing", "name"] as const).map((key, i) => (
            <label className="grid gap-1" key={key}>
              {["Greeting", "Sign-off", "Your name"][i]}
              <input
                maxLength={60}
                value={value[key]}
                placeholder={["Hi", "Best", "Optional"][i]}
                onChange={(e) => change({ [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <label>
          Default reminder for new messages{" "}
          <select
            value={value.days}
            onChange={(e) => change({ days: Number(e.target.value) })}
          >
            {[0, 1, 2, 3, 5, 7, 14].map((d) => (
              <option key={d} value={d}>
                {d
                  ? "After " +
                    d +
                    (d === 1 ? " day" : " days") +
                    " without a reply"
                  : "Off"}
              </option>
            ))}
          </select>
        </label>
        <p>
          Override this in Compose. Changing the default leaves existing
          reminders unchanged.
        </p>
        <div className="row">
          <button className="btn primary" onClick={() => apply("save")}>
            Save reply preferences
          </button>
          <button className="btn" onClick={() => apply("reset")}>
            Restore defaults
          </button>
        </div>
      </fieldset>
      {(note || query.error) && (
        <p role="status">{note || query.error?.message}</p>
      )}
    </section>
  );
}

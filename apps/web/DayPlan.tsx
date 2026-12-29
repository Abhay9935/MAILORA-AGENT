import { useMemo, useState } from "react";
import { routineNotice, dayPlan, link, signalsFor } from "../attention";
import { api, useData, refreshPaths } from "./shared";
import type { Item } from "../api/enginePolicy";
import { canSuggest, type Source } from "../decision";
export default function DayPlan({ items }: { items: Item[] }) {
  const messages = useData<Source[]>("/google/messages");
  const away = useData("/away");
  const [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const mail = messages.data || [];
  const log = away.data?.log || [];
  const top = dayPlan(mail, items, log);
  const replies = useMemo(() => {
    const seen = new Set<string>();
    return [...mail]
      .sort((a, b) => b.date - a.date)
      .filter((m: Source & { threadId?: string }) => {
        const key = m.threadId || m.id;
        if (
          seen.has(key) ||
          m.labels.some((x) => ["DRAFT", "SPAM", "TRASH"].includes(x))
        )
          return false;
        seen.add(key);
        return (
          m.labels.includes("INBOX") &&
          !m.labels.includes("SENT") &&
          !routineNotice(m) &&
          canSuggest(m) &&
          signalsFor(m).ask
        );
      });
  }, [mail]);
  async function act(body: object) {
    lock(true);
    fail("");
    try {
      await api("/engine", body);
      await refreshPaths("/engine", "/modes");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  if (messages.isPending)
    return <p role="status">Checking recent mail for today’s plan…</p>;
  if (messages.error)
    return <p role="alert">Cannot load the plan. Refresh to try again.</p>;
  const stopped = log.filter(
    (s: any) => s.at > Date.now() - 86400000 && s.reason.startsWith("Stopped"),
  );
  const promises = mail.filter(
    (m) =>
      !m.labels.some((k) => ["DRAFT", "SPAM", "TRASH"].includes(k)) &&
      !routineNotice(m) &&
      signalsFor(m).promise &&
      !signalsFor(m).bulk &&
      !items.some(
        (t) => t.source === m.id && t.promise && t.state !== "active",
      ),
  );
  return (
    <div className="grid gap-2 break-words">
      <h3>Suggested focus</h3>

      {away.error && <p>Automation history unavailable. Check Integrations.</p>}
      {!top.length && <p>Nothing urgent found in these messages and tasks.</p>}
      {top.map((x) => (
        <a className="focus-card" key={x.href} href={x.href}>
          <span className="focus-tag">{x.badge}</span>
          <span className="focus-copy">
            <strong>{x.title || "Open source"}</strong>
            <small>{x.detail}</small>
          </span>
          <span aria-hidden="true">→</span>
        </a>
      ))}
      <details>
        <summary>How suggestions work</summary>Local rules check up to 150
        recent messages and 200 work items. Check dates and requests against the
        original. A question may already be resolved.
      </details>
      {replies.length > 0 && (
        <details>
          <summary>Possible replies owed ({replies.length})</summary>
          {replies.map((m) => (
            <p key={m.id}>
              <a href={link(m.id)}>
                {m.from} · {signalsFor(m).ask?.slice(0, 180)}
              </a>
            </p>
          ))}
        </details>
      )}
      {stopped.length > 0 && (
        <details>
          <summary>
            Stopped by automation in the past day ({stopped.length})
          </summary>
          {stopped.map((s: any) => (
            <p key={s.id}>
              <a href={link(s.source)}>{s.subject || s.sender}</a> · {s.reason}
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>Possible promises ({promises.length}) and follow-ups</summary>
        {items
          .filter((i) => i.replyThread && i.state === "active")
          .map((i) => (
            <p key={i.id}>
              <a href={i.source ? link(i.source) : "#Tasks"}>
                Awaiting a reply · {i.title}
              </a>
            </p>
          ))}
        {promises.map((m) => {
          const t = items.find((x) => x.source === m.id && x.promise);
          if (t && t.state !== "active") return null;
          const title =
            (m.labels.includes("SENT") ? "You promised" : "They promised") +
            " · " +
            signalsFor(m).promise;
          return (
            <div key={m.id}>
              <a href={link(m.id)}>{title}</a> · {m.from}
              {t ? (
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => act({ id: t.id, action: "complete" })}
                >
                  Complete task
                </button>
              ) : (
                <>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      act({
                        kind: "task",
                        promise: true,
                        source: m.id,
                        title: title.slice(0, 200),
                      })
                    }
                  >
                    Track in Tasks
                  </button>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      act({
                        kind: "task",
                        promise: true,
                        source: m.id,
                        title: title.slice(0, 200),
                        dismissed: true,
                      })
                    }
                  >
                    Dismiss promise
                  </button>
                </>
              )}
            </div>
          );
        })}
        {error && <p role="alert">{error}</p>}
      </details>
    </div>
  );
}

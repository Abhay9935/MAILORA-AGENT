import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useData, api, refresh } from "./shared";
type Match = { id: string; subject: string; from: string; reason: string };
type Log = Match & {
  source: string;
  sender: string;
  at: number;
  state?: string;
  due: number;
  rule: string;
  updated: number;
};
type Preview = {
  token: string;
  rows: Match[];
  rule: { addresses: string[]; text: string; days: number };
};
export default function Away() {
  const { data, error, refetch } = useData("/away");
  const [preview, set] = useState<Preview>();
  const [filter, choose] = useState("All");
  const [status, say] = useState("");
  const [count, size] = useState(0);
  const action = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: unknown }) => {
      const result = await api(path, body);
      if (path === "/away/preview") {
        set(result);
        return;
      }
      set(undefined);
      say(
        path === "/outbox"
          ? "Reply cancelled."
          : body && preview
            ? "Rule enabled."
            : "Automatic replies stopped.",
      );
      await refresh();
    },
  });
  const log: Log[] = data?.log || [];
  const last = log
    .filter((l) => l.rule === data?.version)
    .sort((a, b) => b.at - a.at)[0];
  return (
    <section className="card grid gap-3 break-words">
      <h2>Automatic replies</h2>
      <p>
        1 · Suggest a reply. 2 · Prepare a draft for your approval. 3 ·
        Auto-reply sends your approved text to chosen addresses without asking
        again.
      </p>
      <p>
        Only new, direct unread mail from the last hour qualifies. No lists,
        notifications, replies or self-mail. Money, legal, account security, HR,
        angry or unclear content can stop a reply. Checks can miss unusual
        wording.
      </p>
      <p>
        One reply per sender per rule and per UTC day. Three per rule per UTC
        day. Cancel for at least two minutes before delivery. Quiet hours and
        Pause agents stop automatic replies. In-flight sends cannot be recalled.
      </p>
      {data?.until ? (
        <>
          <strong>
            Level 3 · Enabled until {new Date(data.until).toLocaleString()}
          </strong>
          <p>{data.addresses.join(", ")}</p>
          <blockquote className="whitespace-pre-wrap">{data.text}</blockquote>
          <p>
            {last
              ? "Last check · " + new Date(last.at).toLocaleString()
              : "Waiting for new mail."}{" "}
            The next eligible match will queue. Stop before changing the rule.
          </p>
          <button
            className="btn"
            onClick={() =>
              action.mutate({ path: "/away", body: { rule: null } })
            }
          >
            Stop automatic replies
          </button>
        </>
      ) : (
        <details>
          <summary>Level 3 off · Set up automatic replies</summary>
          <form
            className="grid gap-2"
            onChange={() => set(undefined)}
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              action.mutate({
                path: "/away/preview",
                body: {
                  addresses: String(f.get("addresses"))
                    .split(",")
                    .map((x) => x.trim()),
                  text: f.get("text"),
                  days: Number(f.get("days")),
                },
              });
            }}
          >
            <fieldset className="grid gap-2" disabled={action.isPending}>
              <label>
                Approved addresses (1–5, comma separated)
                <input
                  required
                  multiple
                  type="email"
                  name="addresses"
                  onChange={(e) => size(e.target.value.split(",").length)}
                />
              </label>
              {count > 2 && (
                <p>
                  Several recipients selected. Consider limiting this to your
                  closest contacts.
                </p>
              )}
              <label>
                Exact reply text
                <textarea required name="text" maxLength={500} />
              </label>
              <label>
                Days
                <input
                  type="number"
                  name="days"
                  required
                  defaultValue={1}
                  min={1}
                  max={7}
                />
              </label>
              <button className="btn" disabled={action.isPending}>
                Preview matches
              </button>
            </fieldset>
          </form>
          {preview && (
            <div>
              <strong>
                Simulation only · Treating recent examples as new arrivals
              </strong>
              <p>
                {preview.rule.addresses.join(", ")} · {preview.rule.days} day(s)
              </p>
              <blockquote className="whitespace-pre-wrap">
                {preview.rule.text}
              </blockquote>
              {preview.rows.map((r, i) => (
                <p key={i}>
                  {r.id ? "" : "Synthetic · "}
                  {r.from} · {r.subject} · {r.reason}
                </p>
              ))}
              <button
                className="btn primary"
                disabled={action.isPending}
                onClick={() =>
                  action.mutate({
                    path: "/away",
                    body: { rule: preview.rule, token: preview.token },
                  })
                }
              >
                Approve text and enable Level 3
              </button>
            </div>
          )}
        </details>
      )}
      <p role="status">
        {status} {log.filter((x) => x.state === "queued").length} queued
      </p>
      <button className="btn" onClick={() => void refetch()}>
        Refresh decisions
      </button>
      <label>
        Recent decisions (up to 100){" "}
        <select value={filter} onChange={(e) => choose(e.target.value)}>
          {["All", "Sent", "Stopped or excluded", "Queued"].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      {log
        .filter(
          (l) =>
            filter === "All" ||
            (filter === "Stopped or excluded"
              ? !["queued", "sent"].includes(l.state || "")
              : l.state === filter.toLowerCase()),
        )
        .map((l) => (
          <div key={l.id}>
            <small>
              {new Date(l.at).toLocaleString()} · Rule {l.rule.slice(0, 8)} ·{" "}
              {l.sender}
            </small>
            <p>
              <a
                href={"#Smart%20Inbox?message=" + encodeURIComponent(l.source)}
              >
                {l.subject || "Open message"}
              </a>{" "}
              · {l.reason}
            </p>
            {l.state && (
              <strong>
                {l.state} · {new Date(l.updated).toLocaleString()}
              </strong>
            )}
            {l.state === "queued" && (
              <button
                className="btn"
                disabled={action.isPending}
                onClick={() =>
                  action.mutate({ path: "/outbox", body: { id: l.id } })
                }
              >
                Cancel reply · due {new Date(l.due).toLocaleString()}
              </button>
            )}
            {l.state === "uncertain" && (
              <p>Check Gmail Sent before replying.</p>
            )}
          </div>
        ))}
      {(error || action.error) && (
        <p role="alert">{(error || action.error)?.message}</p>
      )}
    </section>
  );
}

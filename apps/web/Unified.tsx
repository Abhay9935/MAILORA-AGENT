import { useState } from "react";
import { useQueries, useMutation } from "@tanstack/react-query";
import { api, useData, client, refresh } from "./shared";
import type { Letter } from "../api/accounts";
type Account = { id: string; email: string; provider: "gmail" | "outlook" };
type Status = { accounts: Account[]; gmail: boolean; outlook: boolean };
type Page = { letters: Letter[]; next?: string };
export function Accounts() {
  const info = useData<Status>("/accounts");
  const [provider, pick] = useState<"gmail" | "outlook">("gmail");
  const [notice, set] = useState("");
  const action = useMutation({
    mutationFn: async (data: { id: string } | { email: string }) => {
      if ("id" in data) {
        const { revoked } = await api("/accounts/disconnect", data);
        client.removeQueries({ queryKey: ["linked", data.id] });
        await refresh();
        set(
          revoked
            ? "Google access revoked."
            : "Local access removed. Revoke the app in your provider settings as well.",
        );
      } else {
        const { url } = await api("/accounts/connect", {
          provider,
          email: data.email,
        });
        location.assign(url);
      }
    },
  });
  return (
    <section className="card home">
      <h2>Additional mailboxes</h2>
      <p>
        Read inbox messages from your other accounts in the{" "}
        <a href="#Unified%20Inbox">Unified Inbox</a>. MailOS uses separate
        read-only grants. Sending, assistant access and background automation
        remain limited to your primary Gmail.
      </p>
      {info.data?.accounts.map((a) => (
        <div className="row" key={a.id}>
          <strong>{a.email}</strong>
          <small>{a.provider}</small>
          <button
            className="btn"
            disabled={action.isPending}
            onClick={() =>
              confirm("Remove access to " + a.email + "?") &&
              action.mutate({ id: a.id })
            }
          >
            Disconnect mailbox
          </button>
        </div>
      ))}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          action.mutate({
            email: String(new FormData(e.currentTarget).get("email")),
          });
        }}
      >
        <select
          aria-label="Mailbox provider"
          value={provider}
          onChange={(e) => pick(e.target.value as typeof provider)}
        >
          <option value="gmail">Gmail</option>
          <option value="outlook">Outlook</option>
        </select>
        <input
          type="email"
          name="email"
          aria-label="Secondary address"
          placeholder="Your other email address"
          required
        />
        <button
          className="btn"
          disabled={!info.data?.[provider] || action.isPending}
        >
          Authorize read access
        </button>
      </form>
      {info.data && !info.data[provider] && (
        <p>
          Configure {provider === "gmail" ? "Google" : "Microsoft"} OAuth and
          review the provider terms first. Use {location.origin}
          /api/accounts/callback as the redirect URI.
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {(action.error || info.error) && (
        <p role="alert">{(action.error || info.error)?.message}</p>
      )}
    </section>
  );
}
export default function Unified() {
  const linked = useData<Status>("/accounts");
  const primary = useData<{ email?: string }>("/google/status");
  const [pages, setPages] = useState<Record<string, string[]>>({});
  const [query, search] = useState("");
  const [filter, choose] = useState("");
  const [unread, toggle] = useState(false);
  const accounts = linked.data?.accounts || [];
  const results = useQueries({
    queries: accounts.map((a) => {
      const token = pages[a.id]?.at(-1) || "";
      return {
        queryKey: ["linked", a.id, token],
        queryFn: () =>
          api<Page>(
            "/accounts/" + a.id + "/inbox?page=" + encodeURIComponent(token),
          ),
        refetchInterval: false as const,
        refetchOnWindowFocus: false,
        gcTime: 0,
      };
    }),
  });
  const local = useData<(Letter & { labels: string[] })[]>("/google/messages");
  const letters = [
    ...(primary.data?.email
      ? (local.data || [])
          .filter((m) => m.labels.includes("INBOX"))
          .map((m) => ({
            ...m,
            account: "primary",
            unread: m.labels.includes("UNREAD"),
          }))
      : []),
    ...results.flatMap((r) => r.data?.letters || []),
  ]
    .filter(
      (m) =>
        (!filter || filter === m.account) &&
        (!unread || m.unread) &&
        (m.from + " " + m.subject + " " + m.body)
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.date - a.date);
  const address = (id: string) =>
    id === "primary"
      ? primary.data?.email
      : accounts.find((a) => a.id === id)?.email;
  return (
    <div className="home">
      <section className="card">
        <div className="row">
          <input
            type="search"
            className="flex-1"
            aria-label="Search loaded messages"
            placeholder="Search loaded messages"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label="Filter by mailbox"
            value={filter}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All mailboxes</option>
            {primary.data?.email && (
              <option value="primary">{primary.data.email}</option>
            )}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.email}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={unread}
              onChange={(e) => toggle(e.target.checked)}
            />
            Unread
          </label>
        </div>
        <p>
          Primary cache and one live page per linked mailbox. Secondary messages
          are read-only. <a href="#Integrations">Manage accounts →</a>
        </p>
        {[linked.error, primary.error, local.error].map(
          (e, i) =>
            e && (
              <p role="alert" key={i}>
                {e.message}
              </p>
            ),
        )}
        {accounts.map(({ id, email }, i) => {
          const r = results[i],
            previous = pages[id] || [],
            next = r.data?.next;
          return (
            <div className="row" key={id}>
              <span>
                {email} · Page {previous.length + 1}
              </span>
              <button
                className="btn"
                disabled={!previous.length || r.isFetching}
                onClick={() =>
                  setPages({ ...pages, [id]: previous.slice(0, -1) })
                }
              >
                Previous
              </button>
              <button
                className="btn"
                disabled={r.isFetching || !next}
                onClick={() =>
                  next && setPages({ ...pages, [id]: [...previous, next] })
                }
              >
                Next
              </button>
              <button
                className="btn"
                disabled={r.isFetching}
                onClick={() => r.refetch()}
              >
                {r.isFetching ? "Loading…" : "Refresh"}
              </button>
              {r.error && <p role="alert">{r.error.message}</p>}
            </div>
          );
        })}
      </section>
      {!letters.length && (
        <p>
          {results.some((r) => r.isFetching) || local.isPending
            ? "Loading mail…"
            : "No matching messages in the loaded pages."}
        </p>
      )}
      {letters.map((m) => (
        <details className="card" key={m.account + ":" + m.id}>
          <summary>
            <small>
              {address(m.account)} · {new Date(m.date).toLocaleString()}
            </small>
            <h3>
              {m.unread ? "● " : ""}
              {m.subject || "(No subject)"}
            </h3>
            {m.from}
          </summary>
          <div className="whitespace-pre-wrap my-4">{m.body}</div>
          {m.account === "primary" && (
            <a href={"#Smart%20Inbox?message=" + encodeURIComponent(m.id)}>
              Open conversation →
            </a>
          )}
        </details>
      ))}
    </div>
  );
}

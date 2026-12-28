import { routineNotice, link, signalsFor } from "../../attention";
import { useData } from "../shared";
import type { EngineSnapshot } from "../../api/enginePolicy";
import { useMemo, useState, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Mail, Plus, Search, ChevronRight } from "lucide-react";
import { api } from "../shared";
import { Panel } from "../MailUtils";
import { network, type Person, type MailSummary } from "./model";
import type { ContactRecord } from "../../api/relationships";
import "./relationships.css";

const initials = (p: Person) =>
  p.name === p.email
    ? p.email.slice(0, 2).toUpperCase()
    : p.name
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0])
        .join("")
        .toUpperCase();
const ago = (p: Person) =>
  p.days === Infinity
    ? "No recent mail"
    : p.days === 0
      ? "Today"
      : p.days === 1
        ? "Yesterday"
        : p.days + " days ago";
function Graph({
  people,
  current,
  pick,
}: {
  people: Person[];
  current: Person;
  pick: (email: string, trigger: HTMLButtonElement) => void;
}) {
  const nodes = people.slice(0, 8);
  if (!nodes.includes(current)) nodes[7] = current;
  const points = nodes.map((p, i) => {
    const angle = (i * Math.PI * 2) / nodes.length - Math.PI / 2;
    return { p, x: 50 + 35 * Math.cos(angle), y: 50 + 35 * Math.sin(angle) };
  });
  return (
    <div className="rel-map" role="group" aria-label="Mailbox relationships">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r="35"
          fill="none"
          stroke="var(--line)"
          strokeWidth=".4"
          strokeDasharray="1 2"
        />
        {points.map(({ p, x, y }) => (
          <line
            key={p.email}
            x1="50"
            y1="50"
            x2={x}
            y2={y}
            stroke={current === p ? "var(--accent)" : "var(--muted)"}
            opacity={current === p ? 1 : 0.5}
            strokeWidth={0.35 + p.score / 90}
          />
        ))}
      </svg>
      <strong>You</strong>
      {points.map(({ p, x, y }) => (
        <button
          key={p.email}
          style={{ left: x + "%", top: y + "%" }}
          aria-label={
            p.name === p.email
              ? "Show " + p.email
              : "Show " + p.name + ", " + p.email
          }
          aria-pressed={p === current}
          onClick={(event) => pick(p.email, event.currentTarget)}
          title={p.email}
        >
          <b aria-hidden="true" data-initials={initials(p)} />
          <span>{p.name.split(" ")[0]}</span>
        </button>
      ))}
    </div>
  );
}
type Props = {
  graph: boolean;
  owner: string;
  google: boolean;
  mail: MailSummary[];
  write: (email: string) => void;
};
export default function Relationships({
  graph,
  owner,
  google,
  mail,
  write,
}: Props) {
  const work = useData<EngineSnapshot>("/engine");
  const [query, search] = useState(""),
    [filter, show] = useState("All"),
    [selected, pick] = useState("");
  const origin = useRef<HTMLButtonElement>(null);
  const details = useRef<HTMLElement>(null);
  const directory = useRef<HTMLDivElement>(null);
  function showContact(email: string, trigger: HTMLButtonElement) {
    origin.current = trigger;
    pick(email);
    say("");
    update.reset();
    if (matchMedia("(max-width: 990px)").matches) {
      requestAnimationFrame(() => {
        details.current?.focus({ preventScroll: true });
        details.current?.scrollIntoView({ block: "start" });
      });
    }
  }
  const [editor, edit] = useState<Person | "new" | null>(null);
  const [note, say] = useState("");
  const saved = useQuery({
    queryKey: ["/relationships"],
    queryFn: () => api<ContactRecord[]>("/relationships"),
    refetchInterval: false,
  });
  const book = useQuery({
    queryKey: ["/google/contacts"],
    queryFn: () => api<{ name: string; email: string }[]>("/google/contacts"),
    enabled: google,
    refetchInterval: false,
    staleTime: 300000,
  });
  const people = useMemo(
    () => network(owner, mail, saved.data || [], google ? book.data || [] : []),
    [owner, mail, google, saved.data, book.data],
  );
  const match = people.filter(
    (p) =>
      [p.name, p.email, p.record?.profile?.organization]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (!graph || p.messages.length),
  );
  const filters: Record<string, (p: Person) => boolean> = {
    All: () => true,
    Saved: (p) => !!p.record?.profile,
    Suggestions: (p) => !!p.reason && !p.record?.dismissed,
    Dismissed: (p) => !!p.record?.dismissed,
  };
  const rows = match.filter(filters[filter]);
  const current = rows.find((p) => p.email === selected) || rows[0];
  const update = useMutation({
    mutationFn: async ({
      action,
      email,
      profile,
      version,
    }: {
      action: string;
      email: string;
      profile?: object;
      version?: string;
    }) => {
      if (email.toLowerCase() === owner.toLowerCase())
        throw Error("Use another person’s email.");
      if (
        action === "save" &&
        editor === "new" &&
        people.some((p) => p.email === email.toLowerCase() && p.record?.profile)
      )
        throw Error("Already saved. Open this contact to edit it.");
      await api("/relationships", { action, email, profile, version });
    },
    onSuccess: async (_, v) => {
      await saved.refetch();
      edit(null);
      if (v.action === "save") {
        show("Saved");
        search("");
        pick(v.email.toLowerCase());
      }
      say(
        (
          {
            save: "Contact saved in Mailora.",
            remove:
              "Saved details removed. Mail and Google contacts are unchanged.",
            dismiss: "Suggestion dismissed. Restore it under Dismissed.",
            restore: "Suggestion restored.",
          } as Record<string, string>
        )[v.action],
      );
    },
  });
  function open(p: Person | "new") {
    say("");
    update.reset();
    edit(p);
  }
  const profile = current?.record?.profile;
  const controls = (p: Person, action: string) =>
    update.mutate({ action, email: p.email, version: p.record?.version });
  return (
    <div className="rel">
      <div className="mx-row">
        <label className="rel-search">
          <Search size={17} />
          <input
            type="search"
            value={query}
            aria-label="Find contacts"
            placeholder="Search name, email or organization"
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {!graph && (
          <button className="btn primary" onClick={() => open("new")}>
            <Plus size={16} /> Add contact
          </button>
        )}
        <a href={graph ? "#Contacts" : "#Relationship%20Graph"}>
          {graph ? "Contacts" : "Relationship graph"} →
        </a>
      </div>
      <p>
        Based on {mail.length} recently cached messages
        {google ? " and your Google contacts" : ""}.{" "}
        {graph
          ? "Lines show your email activity with each person."
          : "Saved details stay in Mailora."}
      </p>
      {book.error && google && (
        <p role="alert">
          Google Contacts unavailable. Showing your Mailora contacts and email
          activity.
        </p>
      )}
      {saved.error && <p role="alert">{saved.error.message}</p>}
      <div className="mx-row">
        {Object.entries(filters).map(([key, f]) => (
          <button
            key={key}
            aria-current={key === filter}
            onClick={() => {
              show(key);
              pick("");
              say("");
            }}
          >
            {key} · {match.filter(f).length}
          </button>
        ))}
      </div>
      {note && <p role="status">{note}</p>}
      {!editor && update.error && <p role="alert">{update.error.message}</p>}
      {saved.isPending || (google && book.isPending) ? (
        <p>Loading contacts…</p>
      ) : !current ? (
        <p className="card">
          {filter === "Suggestions"
            ? "No follow-ups suggested. Suggestions need two-way email activity."
            : "No matching people. Try another filter or search."}
        </p>
      ) : (
        <div className="rel-grid">
          <section className="card rel-directory">
            {graph && (
              <>
                <Graph people={rows} current={current} pick={showContact} />
                <small>
                  Up to eight matches on the map. Select anyone below to show
                  them.
                </small>
              </>
            )}
            <div
              className="rel-list"
              ref={directory}
              role="group"
              aria-label="People"
            >
              {rows.map((p) => (
                <button
                  key={p.email}
                  aria-current={current === p}
                  onClick={(event) => showContact(p.email, event.currentTarget)}
                >
                  <b aria-hidden="true" data-initials={initials(p)} />
                  <span>
                    <strong>{p.name}</strong>
                    <small>{p.name === p.email ? ago(p) : p.email}</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
          </section>
          <section
            className="card rel-detail"
            aria-label="Contact details"
            ref={details}
            tabIndex={-1}
          >
            <button
              className="rel-return"
              onClick={() => {
                const trigger = origin.current?.isConnected
                  ? origin.current
                  : directory.current?.querySelector("button");
                trigger?.focus({ preventScroll: true });
                trigger?.scrollIntoView({ block: "center" });
              }}
            >
              ← Back to people
            </button>
            <small>
              {profile
                ? "Saved in Mailora"
                : current.google
                  ? "Google contact"
                  : "From email"}
            </small>
            <h2>{current.name}</h2>
            {current.name !== current.email && <p>{current.email}</p>}
            {profile?.organization && <strong>{profile.organization}</strong>}
            {profile?.source && (
              <a href={link(profile.source)}>Saved contact source</a>
            )}
            {current.messages[0] && (
              <p>
                <a href={link(current.messages[0].id)}>
                  Last cached interaction ·{" "}
                  {new Date(current.messages[0].date).toLocaleString()}
                </a>
              </p>
            )}
            {current.messages.map((m) => {
              const task = work.data?.items.find(
                (i) => i.source === m.id && i.kind === "task",
              );
              const message = { ...m, body: m.body || "" };
              const signals = signalsFor(message);
              const quote =
                !signals.bulk && !routineNotice(message) && signals.promise;
              if (task && task.state !== "active") return null;
              return quote || task ? (
                <p key={m.id}>
                  <a href={link(m.id)}>
                    {task
                      ? "Pending · " + task.title
                      : "Possible promise · " + quote}
                  </a>
                </p>
              ) : null;
            })}
            <small>
              Review suggestions against the original. Saved notes and tasks
              remain after disconnect. Remove them here or erase the workspace.
            </small>
            {profile?.notes && (
              <p className="whitespace-pre-wrap">{profile.notes}</p>
            )}
            <div className="mx-row">
              <button
                className="btn primary"
                onClick={() => write(current.email)}
              >
                <Mail size={16} /> Write
              </button>
              <button className="btn" onClick={() => open(current)}>
                {profile ? "Edit contact" : "Review and save"}
              </button>
              {profile && (
                <button
                  disabled={update.isPending}
                  onClick={() => {
                    if (
                      confirm(
                        "Remove saved details for " +
                          current.email +
                          " from Mailora?",
                      )
                    )
                      controls(current, "remove");
                  }}
                >
                  Remove
                </button>
              )}
            </div>
            {(current.reason || current.record?.dismissed) && (
              <div className="rel-tip">
                {current.record?.dismissed ? (
                  <button
                    disabled={update.isPending}
                    onClick={() => controls(current, "restore")}
                  >
                    Restore suggestion
                  </button>
                ) : (
                  <>
                    <strong>Suggested follow-up</strong>
                    <p>{current.reason}</p>
                    <button
                      disabled={update.isPending}
                      onClick={() => controls(current, "dismiss")}
                    >
                      Dismiss suggestion
                    </button>
                  </>
                )}
              </div>
            )}
            <hr />
            <div className="mx-row">
              <strong>Email activity</strong>
              {current.score} / 100
            </div>
            <progress
              aria-label="Email activity"
              value={current.score}
              max="100"
            />
            <p>
              {current.sent} sent · {current.received} received · {ago(current)}
            </p>
            <details>
              <summary>How is this calculated?</summary>
              <p>
                Five points per message up to 40. Up to 40 for recency, falling
                to zero after 90 days. Another 20 for two-way mail. This
                measures email activity only.
              </p>
            </details>
            <hr />
            <strong>Recent conversations</strong>
            {!current.messages.length && (
              <p>No messages in the recent cache.</p>
            )}
            {current.messages.slice(0, 8).map((m) => (
              <a
                className="rel-link"
                key={m.id}
                href={"#Smart%20Inbox?message=" + encodeURIComponent(m.id)}
              >
                {m.subject || "Untitled"}
                <small>
                  {m.labels.includes("SENT") ? "Sent" : "Received"} ·{" "}
                  {new Date(m.date).toLocaleDateString()}
                </small>
              </a>
            ))}
          </section>
        </div>
      )}
      {editor && (
        <Panel
          title={editor === "new" ? "New contact" : "Review contact"}
          close={() => {
            if (!update.isPending) {
              edit(null);
              update.reset();
            }
          }}
        >
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const email = String(f.get("email")).trim().toLowerCase();
              update.mutate({
                action: "save",
                email,
                version:
                  editor === "new"
                    ? people.find((p) => p.email === email)?.record?.version
                    : editor.record?.version,
                profile: {
                  name: f.get("name"),
                  organization: f.get("organization"),
                  notes: f.get("notes"),
                  source: f.get("source") || undefined,
                },
              });
            }}
          >
            {editor !== "new" && (
              <p>
                Check the address and suggested name from{" "}
                {editor.google ? "Google Contacts" : "email headers"} before
                saving. No changes are made to Google Contacts.
              </p>
            )}
            <label>
              Email
              <input
                type="email"
                name="email"
                required
                readOnly={editor !== "new"}
                defaultValue={editor === "new" ? "" : editor.email}
              />
            </label>
            <label>
              Name
              <input
                name="name"
                maxLength={120}
                required
                defaultValue={
                  editor === "new"
                    ? ""
                    : editor.record?.profile?.name || editor.proposed
                }
              />
            </label>
            <label>
              Organization
              <input
                name="organization"
                maxLength={120}
                defaultValue={
                  editor === "new" ? "" : editor.record?.profile?.organization
                }
              />
            </label>
            {editor !== "new" && (
              <label>
                Source for this note
                <select
                  name="source"
                  defaultValue={editor.record?.profile?.source || ""}
                >
                  <option value="">My own note</option>
                  {editor.record?.profile?.source &&
                    !editor.messages.some(
                      (m) => m.id === editor.record?.profile?.source,
                    ) && (
                      <option value={editor.record.profile.source}>
                        Saved source
                      </option>
                    )}
                  {editor.messages.map((m) => (
                    <option key={m.id} value={m.id}>
                      {new Date(m.date).toLocaleDateString()} · {m.subject}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Private notes
              <textarea
                name="notes"
                maxLength={1000}
                defaultValue={
                  editor === "new" ? "" : editor.record?.profile?.notes
                }
              />
            </label>
            {update.error && <p role="alert">{update.error.message}</p>}
            <button className="btn primary" disabled={update.isPending}>
              Save contact
            </button>
          </form>
        </Panel>
      )}
    </div>
  );
}

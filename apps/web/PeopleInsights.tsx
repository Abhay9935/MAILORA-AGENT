import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Star } from "lucide-react";
import type { Person } from "../api/people";
import { useData, refresh, api } from "./shared";
function Editor({ person, close }: { person?: Person; close: () => void }) {
  const save = useMutation({
    mutationFn: (body: unknown) => api("/people", body),
    onSuccess: async () => {
      await refresh();
      close();
    },
  });
  const p = person?.saved;
  return (
    <form
      className="home card"
      onSubmit={(ev) => {
        ev.preventDefault();
        const data = new FormData(ev.currentTarget);
        save.mutate({
          ...Object.fromEntries(data),
          vip: data.has("vip"),
          review: data.has("review"),
        });
      }}
    >
      <h3>Contact preferences</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {(
          [
            "email",
            "name",
            "organization",
            "relationship",
            "preference",
          ] as const
        ).map((k) => (
          <label key={k} className="grid gap-1">
            {k}
            <input
              type={k === "email" ? "email" : "text"}
              required={k === "email"}
              readOnly={k === "email" && !!person}
              name={k}
              defaultValue={k === "email" ? person?.email : p?.[k]}
              maxLength={
                {
                  name: 100,
                  email: 254,
                  organization: 120,
                  relationship: 80,
                  preference: 500,
                }[k]
              }
            />
          </label>
        ))}
      </div>
      <label>
        <input type="checkbox" name="vip" defaultChecked={p?.vip} />
        VIP sender
      </label>
      <label>
        <input type="checkbox" name="review" defaultChecked={p?.review} />
        Require review of new task proposals
      </label>
      <p>
        Addresses from headers are unverified. Preferences never grant sending
        rights.
      </p>
      <div className="row">
        <button className="btn primary" disabled={save.isPending}>
          Save contact
        </button>
        <button type="button" className="btn" onClick={close}>
          Cancel
        </button>
        {p && (
          <button
            type="button"
            className="btn"
            onClick={() =>
              confirm(
                "Remove saved preferences? Message history stays in your mailbox.",
              ) && save.mutate({ email: p.email, remove: true })
            }
          >
            Remove profile
          </button>
        )}
      </div>
      {save.error && <p role="alert">{save.error.message}</p>}
    </form>
  );
}
function Graph({
  people,
  select,
}: {
  people: Person[];
  select: (v: string) => void;
}) {
  const shown = people.slice(0, 10);
  return (
    <svg
      viewBox="0 0 600 350"
      aria-label="Recent contacts connected to you by mail"
      className="w-full max-w-3xl mx-auto"
    >
      {shown.map((p, i) => {
        const x = i % 2 ? 490 : 110,
          y = 35 + Math.floor(i / 2) * 69;
        const label = p.saved?.name || p.email;
        return (
          <g
            key={p.email}
            role="button"
            tabIndex={0}
            className="cursor-pointer"
            onClick={() => select(p.email)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                select(p.email);
              }
            }}
          >
            <title>
              {p.email} · {p.threads} conversations
            </title>
            {p.threads > 0 && (
              <line
                x1="300"
                y1="170"
                x2={x}
                y2={y}
                stroke={p.saved?.vip ? "var(--cyan)" : "var(--accent)"}
                opacity=".6"
                strokeWidth={Math.min(7, 1 + Math.log2(p.threads))}
              />
            )}
            <rect
              x={x - 105}
              y={y - 27}
              width={210}
              height={54}
              rx="13"
              fill="var(--raised)"
              stroke="var(--line)"
            />
            <text x={x} y={y - 3} textAnchor="middle" fill="var(--text)">
              {label.length > 23 ? label.slice(0, 22) + "…" : label}
            </text>
            <text
              x={x}
              y={y + 15}
              textAnchor="middle"
              fontSize="12"
              fill="var(--muted)"
            >
              {p.sent} sent · {p.received} received
            </text>
          </g>
        );
      })}
      <circle
        cx="300"
        cy="170"
        r="37"
        fill="var(--panel)"
        stroke="var(--accent)"
      />
      <text x="300" y="175" textAnchor="middle" fill="var(--text)">
        You
      </text>
    </svg>
  );
}
export default function PeopleInsights({ page }: { page: string }) {
  const { data, error } = useData<Person[]>("/people");
  const [q, search] = useState(""),
    [selected, select] = useState(""),
    [editing, edit] = useState(false);
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <p>Loading contacts…</p>;
  const people = data.filter((p) =>
    [p.email, p.saved?.organization, p.saved?.relationship, p.saved?.name]
      .join(" ")
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  const person = data.find((p) => p.email === selected);
  return (
    <section className="home card mb-5">
      <h2>Communication history</h2>
      <p>
        Up to 200 recent cached messages. Each connection represents
        conversations with a single address. Thicker links show more threads.
        Addresses may be spoofed.
      </p>
      <div className="row">
        <input
          type="search"
          placeholder="Find a contact or organization"
          aria-label="Search communication history"
          className="flex-1"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <button
          className="btn"
          onClick={() => {
            select("");
            edit(true);
          }}
        >
          Add contact
        </button>
      </div>
      {page === "Relationship Graph" && people.length > 0 && (
        <Graph
          people={people}
          select={(email) => {
            edit(false);
            select(email);
          }}
        />
      )}
      <select
        aria-label="Contact history"
        value={selected}
        onChange={(e) => {
          select(e.target.value);
          edit(false);
        }}
      >
        <option value="">Choose a contact ({people.length})</option>
        {people.map((p) => (
          <option key={p.email} value={p.email}>
            {p.saved?.vip ? "★ " : ""}
            {p.saved?.name || p.email} · {p.threads} threads
          </option>
        ))}
      </select>
      {person && !editing && (
        <article>
          <h3 className="row">
            {person.saved?.vip && <Star size={17} />}
            {person.saved?.name} {person.email}
          </h3>
          <p>
            {[
              person.saved?.relationship,
              person.saved?.organization,
              person.saved?.preference,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p>
            {person.unread} unread · {person.awaiting} threads with your message
            last
          </p>
          {person.commitments.map((c, i) => (
            <a key={i} href="#Commitments">
              Open commitment · {c}
            </a>
          ))}
          {person.recent.map((m) => (
            <a
              href={"#Smart%20Inbox?message=" + encodeURIComponent(m.id)}
              key={m.id}
            >
              {new Date(m.date).toLocaleDateString()} ·{" "}
              {m.subject || "(no subject)"}
            </a>
          ))}
          <button className="btn" onClick={() => edit(true)}>
            Edit preferences
          </button>
        </article>
      )}
      {editing && (
        <Editor key={selected} person={person} close={() => edit(false)} />
      )}
    </section>
  );
}

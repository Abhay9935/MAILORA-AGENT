import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Star } from "lucide-react";
import type { Person } from "../api/people";
import { useData, refresh, api } from "./shared";
function Editor({
  person: current,
  contacts,
  close,
}: {
  person?: Person;
  contacts: Person[];
  close: (email?: string) => void;
}) {
  // Keep the revision paired with the values originally shown, even as polling runs.
  const [person] = useState(current);
  const [notes, write] = useState(person?.saved?.notes ?? "");
  const [groups, group] = useState(person?.saved?.groups?.join(", ") ?? "");
  const [source, pick] = useState("");
  const [notice, report] = useState("");
  const [dirty, mark] = useState(false);
  function combine() {
    const other = contacts.find((c) => c.email === source)?.saved;
    if (!other) return;
    const joined = [
      ...new Set([notes.trim(), other.notes].filter(Boolean)),
    ].join("\n\n");
    const tags = [
      ...new Set([
        ...groups
          .toLowerCase()
          .split(",")
          .map((g) => g.trim())
          .filter(Boolean),
        ...(other.groups ?? []),
      ]),
    ];
    if (joined.length > 2000 || tags.length > 12)
      return report(
        "Reduce the combined notes to 2,000 characters and groups to 12 before merging.",
      );
    write(joined);
    group(tags.join(", "));
    pick("");
    mark(true);
    report(
      "Review the combined notes and groups, then save. Both addresses and their policies stay separate.",
    );
  }
  const save = useMutation({
    mutationFn: (body: { email: string } & Record<string, unknown>) =>
      api("/people", body),
    onSuccess: async (_, body) => {
      await refresh();
      close(body.remove ? "" : body.email.toLowerCase());
    },
  });
  const p = person?.saved;
  return (
    <form
      className="home card"
      data-unsaved-draft={dirty}
      onChange={() => mark(true)}
      onSubmit={(ev) => {
        ev.preventDefault();
        const data = new FormData(ev.currentTarget);
        const tags = groups
          .split(",")
          .map((g) => g.trim())
          .filter(Boolean);
        if (tags.length > 12 || tags.some((g) => g.length > 40))
          return report("Enter up to 12 groups with up to 40 characters each.");
        report("");
        save.mutate({
          ...Object.fromEntries(data),
          email: String(data.get("email")),
          version: p?.version,
          notes,
          groups: tags,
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
      <label className="grid gap-1">
        Groups (comma separated)
        <input
          maxLength={504}
          value={groups}
          onChange={(e) => group(e.target.value)}
        />
      </label>
      <label className="grid gap-1">
        Private notes
        <textarea
          rows={4}
          maxLength={2000}
          value={notes}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      {p && contacts.some((c) => c.saved && c.email !== p.email) && (
        <details>
          <summary>Merge notes and groups from another profile</summary>
          <p>
            Only merge information you know belongs to the same person. This
            copies notes and groups. Both addresses, message histories and
            permission settings stay separate.
          </p>
          <div className="row">
            <select
              aria-label="Source profile"
              value={source}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">Choose profile</option>
              {contacts
                .filter((c) => c.saved && c.email !== p.email)
                .map((c) => (
                  <option key={c.email} value={c.email}>
                    {c.email}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!source || save.isPending}
              onClick={combine}
            >
              Combine details
            </button>
          </div>
        </details>
      )}
      {notice && <p role="status">{notice}</p>}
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
        <button
          type="button"
          className="btn"
          disabled={save.isPending}
          onClick={() => close()}
        >
          Cancel
        </button>
        {p && (
          <button
            type="button"
            className="btn"
            disabled={save.isPending}
            onClick={() =>
              confirm(
                "Remove saved notes, groups and preferences? Message history stays in your mailbox.",
              ) &&
              save.mutate({ email: p.email, version: p.version, remove: true })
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
    [group, setGroup] = useState(""),
    [selected, select] = useState(""),
    [editing, edit] = useState(false);
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <p>Loading contacts…</p>;
  const groups = [
    ...new Set(data.flatMap((p) => p.saved?.groups ?? [])),
  ].sort();
  const people = data.filter(
    (p) =>
      (!group || p.saved?.groups?.includes(group)) &&
      [
        p.email,
        p.saved?.organization,
        p.saved?.relationship,
        p.saved?.name,
        p.saved?.notes,
        p.saved?.preference,
        p.saved?.groups?.join(" "),
      ]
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
      {!editing && (
        <>
          <div className="row">
            <input
              type="search"
              placeholder="Find contacts, groups or notes"
              aria-label="Search communication history"
              className="flex-1"
              value={q}
              onChange={(e) => {
                search(e.target.value);
                select("");
              }}
            />
            {(group || groups.length > 0) && (
              <select
                aria-label="Filter contact group"
                value={group}
                onChange={(e) => {
                  setGroup(e.target.value);
                  select("");
                }}
              >
                <option value="">All groups</option>
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            )}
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
          {!people.length && (
            <p>
              {q || group
                ? "No matching contacts. Try another search or group."
                : "Add a contact or sync primary mail to see communication history."}
            </p>
          )}
        </>
      )}
      {person && !editing && (
        <article className="grid gap-3 min-w-0 break-words">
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
          {!!person.saved?.groups?.length && (
            <p>Groups · {person.saved.groups.join(" · ")}</p>
          )}
          {person.saved?.notes && (
            <p className="whitespace-pre-wrap">{person.saved.notes}</p>
          )}
          <p>
            {person.activity} · {person.sent} sent · {person.received} received
            {!!person.last &&
              " · Latest " + new Date(person.last).toLocaleDateString()}
          </p>
          {person.lastSentWithoutReply &&
            Date.now() - person.lastSentWithoutReply.date >= 72 * 3600000 && (
              <a
                href={
                  "#Smart%20Inbox?message=" +
                  encodeURIComponent(person.lastSentWithoutReply.id)
                }
              >
                Check whether a follow-up is needed. A cached thread ends with
                your message from at least three days ago.
              </a>
            )}
          {person.opportunities.map((title, i) => (
            <a key={i} href="#Opportunities">
              Review opportunity · {title}
            </a>
          ))}
          {person.commitments.map((c, i) => (
            <a key={i} href="#Commitments">
              Review commitment · {c}
            </a>
          ))}
          {person.recent.map((m) => (
            <a
              href={"#Smart%20Inbox?message=" + encodeURIComponent(m.id)}
              key={m.id}
            >
              {new Date(m.date).toLocaleDateString()} ·{" "}
              {m.outgoing ? "Sent" : "Received"} · {m.subject || "(no subject)"}
            </a>
          ))}
          <button className="btn" onClick={() => edit(true)}>
            Edit preferences
          </button>
        </article>
      )}
      {editing && (
        <Editor
          key={selected}
          person={person}
          contacts={data}
          close={(email) => {
            if (email !== undefined) {
              search("");
              setGroup("");
              select(email);
            }
            edit(false);
          }}
        />
      )}
    </section>
  );
}

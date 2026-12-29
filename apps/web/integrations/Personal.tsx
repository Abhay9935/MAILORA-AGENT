import { useState, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, client } from "../shared";
import { formats, maxBytes, readRows, type Service } from "./files";
function Results({ rows, name }: { rows: string[]; name: Service }) {
  const [search, filter] = useState(""),
    [limit, more] = useState(10),
    [title, edit] = useState<string | null>(null),
    field = useRef<HTMLInputElement>(null);
  const save = useMutation({
    mutationFn: () =>
      api("/engine", {
        kind: "task",
        title: title?.trim(),
        detail: "From " + name,
      }),
    onSuccess: () => {
      edit(null);
      void client.invalidateQueries({ queryKey: ["/engine"] });
    },
  });
  const list = rows.filter((v) =>
    v.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="grid gap-3 min-w-0">
      {title !== null && (
        <div className="grid gap-2">
          <label>
            Review task title
            <input
              ref={field}
              autoFocus
              value={title}
              maxLength={200}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <p>
            Only the title and service name will be saved to your Mailora
            workspace.
          </p>
          <button
            className="btn primary"
            disabled={save.isPending || !title.trim()}
            onClick={() => save.mutate()}
          >
            Save to Tasks
          </button>
          <button
            className="btn"
            disabled={save.isPending}
            onClick={() => edit(null)}
          >
            Cancel
          </button>
        </div>
      )}
      {save.isSuccess && (
        <p role="status">
          Saved in <a href="#Tasks">Tasks</a>.
        </p>
      )}
      {save.error && <p role="alert">Could not save. Try again.</p>}
      <label>
        Search preview
        <input
          type="search"
          value={search}
          onChange={(e) => {
            filter(e.target.value);
            more(10);
          }}
        />
      </label>
      <small>
        {list.length} matches · {rows.length} rows loaded
      </small>
      {list.slice(0, limit).map((line, i) => (
        <div className="grid gap-1 border-b pb-2" key={i}>
          <span style={{ overflowWrap: "anywhere" }}>{line}</span>
          <button
            className="btn justify-self-start"
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              edit(line.slice(0, 200));
              requestAnimationFrame(() => field.current?.focus());
            }}
          >
            Review as task
          </button>
        </div>
      ))}
      {limit < list.length && (
        <button onClick={() => more(limit + 10)}>Show more</button>
      )}
    </div>
  );
}
function Imports() {
  const [name, choose] = useState<Service>("GitHub"),
    [rows, load] = useState<string[]>([]),
    [error, say] = useState("");
  const version = useRef(0);
  function clear() {
    version.current++;
    load([]);
    say("");
  }
  return (
    <section className="card grid gap-3 min-w-0">
      <h2>Preview an export</h2>
      <p>
        Open a file on this device without connecting an account. The file stays
        in this tab. You can review individual items before saving them as
        tasks.
      </p>
      <label>
        Export source
        <select
          value={name}
          onChange={(e) => {
            clear();
            choose(e.target.value as Service);
          }}
        >
          {Object.keys(formats).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <p>
        {formats[name]}. Unzip first. Select up to 10 files from the same
        service (2 MB total). Preview up to 500 distinct entries, 500 characters
        each.
      </p>
      <input
        aria-label="Choose export"
        className="max-w-full min-w-0"
        type="file"
        multiple
        accept=".json,.csv,.txt,.ics,.md"
        onChange={async (e) => {
          const files = Array.from(e.target.files || []);
          if (!files.length) return;
          e.target.value = "";
          clear();
          const current = version.current;
          if (
            files.length > 10 ||
            files.reduce((n, f) => n + f.size, 0) > maxBytes
          )
            return say("Choose up to 10 files under 2 MB total.");
          const unique = new Set<string>();
          let failed = 0;
          for (const file of files) {
            try {
              const raw = new TextDecoder("utf-8", { fatal: true }).decode(
                await file.arrayBuffer(),
              );
              if (current !== version.current) return;
              for (const row of readRows(name, file.name, raw)) {
                if (unique.size === 500) break;
                unique.add(row);
              }
            } catch {
              failed++;
            }
          }
          if (current !== version.current) return;
          if (!unique.size)
            return say(
              "No readable entries. Check the source and file format. Use a UTF-8 export.",
            );
          if (failed)
            say(
              failed +
                " file(s) could not be read. Check the format and source.",
            );
          load([...unique]);
        }}
      />
      {error && <p role="alert">{error}</p>}
      {!!rows.length && (
        <>
          <button className="btn" onClick={clear}>
            Clear preview
          </button>
          <Results key={version.current} name={name} rows={rows} />
        </>
      )}
    </section>
  );
}
type Link = { name: Service; ready: boolean; active: boolean; linked: boolean };
function Connection({
  link,
  refresh,
}: {
  link: Link;
  refresh: () => Promise<unknown>;
}) {
  const { name, active, ready, linked } = link;
  const action = useMutation({
    gcTime: 0,
    mutationFn: (action: string) =>
      api<{ url?: string; rows?: string[] }>("/services", { name, action }),
    onSuccess: async (data) => {
      if (data.url) location.assign(data.url);
      else await refresh();
    },
  });
  return (
    <section className="card grid gap-2">
      <h2>
        {name} ·{" "}
        {active ? "Connected" : linked ? "Reconnect required" : "Available"}
      </h2>
      <p>
        Read up to five{" "}
        {
          (
            {
              GitHub: "repository names",
              Notion: "shared page titles",
              Outlook: "inbox subjects",
              Zoom: "upcoming meeting titles",
              Slack: "public channel names",
            } as Partial<Record<Service, string>>
          )[name]
        }
        . Mailora stores encrypted access for up to 12 hours. Revoke access with
        the provider to remove its permission.
      </p>
      {ready && (
        <button
          className="btn"
          disabled={action.isPending}
          onClick={() => action.mutate(active ? "read" : "connect")}
        >
          {active ? "Read latest" : "Connect " + name}
        </button>
      )}
      {linked && (
        <button
          className="btn"
          disabled={action.isPending}
          onClick={() => action.mutate("disconnect")}
        >
          Disconnect {name}
        </button>
      )}
      {action.error && <p role="alert">{action.error.message}</p>}
      {active &&
        action.data?.rows &&
        (action.data.rows.length ? (
          <Results name={name} rows={action.data.rows} />
        ) : (
          <p>No results.</p>
        ))}
    </section>
  );
}
export default function Personal() {
  const q = useQuery({
    queryKey: ["/services"],
    queryFn: () => api<Link[]>("/services"),
    refetchInterval: false,
  });
  const result = new URLSearchParams(location.search).get("service");
  return (
    <>
      {result && (
        <p role="status">
          {result === "connected"
            ? "Authorization completed. Check your connection below."
            : "Connection did not finish. Start again from Integrations."}
        </p>
      )}
      {q.error && <p role="alert">Could not load your connections.</p>}
      {q.data
        ?.filter((link) => link.ready || link.linked || link.active)
        .map((link) => (
          <Connection key={link.name} link={link} refresh={q.refetch} />
        ))}
      <Imports />
    </>
  );
}

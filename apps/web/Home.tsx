import { OwnerExport } from "./OwnerExport";
import { preference, sessionEnded, passQuestion } from "./deviceStorage";
import { clearLocalDrafts } from "./OfflineDrafts";
import Setup from "./Setup";
import BriefPanel from "./Brief";
import { Accounts } from "./Unified";
import Connectors from "./Connectors";
import Modes from "./Modes";
import { useQuery } from "@tanstack/react-query";
import { localTime, utcTime, day } from "./MailUtils";
function Meetings() {
  const zone = preference("mailos.zone") || "Asia/Kolkata";
  const start = localTime(Date.now(), zone).slice(0, 10);
  const next = new Date(Date.parse(start) + day).toISOString().slice(0, 10);
  const path =
    "/google/calendar?" +
    new URLSearchParams({
      start: utcTime(start + "T00:00", zone),
      end: utcTime(next + "T00:00", zone),
    });
  const { data, error } = useQuery({
    queryKey: [path],
    queryFn: () => api<{ title: string; start: string; end: string }[]>(path),
    refetchInterval: 300000,
  });
  return (
    <article>
      <h3>Today’s calendar · {zone}</h3>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !data ? (
        <p>Loading meetings…</p>
      ) : !data.length ? (
        <p>No meetings today.</p>
      ) : (
        data.slice(0, 6).map((meeting, i) => (
          <p key={i}>
            {meeting.start.length === 10
              ? "All day"
              : localTime(Date.parse(meeting.start), zone).slice(11)}{" "}
            · {meeting.title}
          </p>
        ))
      )}
    </article>
  );
}
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowRight,
  Inbox,
  SquareCheckBig,
  Bell,
  Workflow,
  ArrowUp,
  ShieldCheck,
  Server,
} from "lucide-react";
import { Orbit } from "./Cover";
import { api, refresh, useData } from "./shared";
import Drive from "./Drive";
import type { EngineSnapshot } from "../api/enginePolicy";
const date = (n?: number) =>
  n ? new Date(n).toLocaleString() : "Not recorded";
function Integrations({ google: g }: { google: any }) {
  const [scopes, set] = useState<string[]>(
    g.scopes.filter((x: string) => x !== "gmail"),
  );
  const request = useMutation({
    mutationFn: async (action: string) => {
      const result = await api(
        "/google/" + action,
        action === "connect"
          ? { scopes }
          : action === "history"
            ? { full: !g.full }
            : {},
      );
      if (result.url) location.assign(result.url);
      else await refresh();
    },
  });
  return (
    <>
      <section className="card">
        <h2>Google Workspace</h2>
        <p>
          {g.email || "Gmail is disconnected"} · Last sync {date(g.lastSync)}
        </p>
        <p>
          Gmail access lets MailOS read, organize, draft and send email. Only
          enable additional permissions you need.
        </p>
        <div className="row">
          {["calendar", "contacts", "drive"].map((x) => (
            <label key={x}>
              <input
                type="checkbox"
                checked={scopes.includes(x)}
                onChange={(e) =>
                  set(
                    e.target.checked
                      ? [...scopes, x]
                      : scopes.filter((s) => s !== x),
                  )
                }
              />
              {x}
            </label>
          ))}
        </div>
        {!g.configured && (
          <p>
            Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and OWNER_EMAIL in
            Worker secrets. Register {location.origin}/api/google/callback as
            the redirect URI.
          </p>
        )}
        {!g.policyReviewed && (
          <p>
            Review Google’s user data and OAuth policies in docs/google.md
            before setting GOOGLE_POLICY_REVIEWED to true.
          </p>
        )}
        <div className="row">
          <button
            disabled={!g.configured || !g.policyReviewed || request.isPending}
            className="btn primary"
            onClick={() => request.mutate("connect")}
          >
            {g.email ? "Authorize selected permissions" : "Connect Gmail"}
          </button>
          {g.email && (
            <>
              <button className="btn" onClick={() => request.mutate("sync")}>
                Sync now
              </button>
              <button
                className="btn"
                onClick={() =>
                  confirm(
                    "Disconnect Google and cancel queued sends? Cached mail remains until erased.",
                  ) && request.mutate("disconnect")
                }
              >
                Disconnect
              </button>
            </>
          )}
        </div>
        {g.email && (
          <article>
            <h3>Mailbox history</h3>
            <p>
              {g.full ? "Full history requested" : "Recent messages only"} ·{" "}
              {g.historyPages || 0} pages imported{" "}
              {g.backfilling ? "· Import in progress" : ""}
            </p>
            <p>
              Full sync stores older messages in D1 and may exhaust free
              storage. Recent mode limits the cache to 250 messages after
              pruning. Imports run in batches.
            </p>
            <button
              className="btn"
              disabled={request.isPending}
              onClick={() =>
                confirm(
                  g.full
                    ? "Switch to recent sync and prune older cached messages?"
                    : "Store the entire mailbox in encrypted D1 within resource limits?",
                ) && request.mutate("history")
              }
            >
              {g.full ? "Switch to recent mail" : "Import full history"}
            </button>
          </article>
        )}
        {request.error && <p role="alert">{request.error.message}</p>}
      </section>
      {g.scopes.includes("drive") && <Drive />}
      <Accounts />
      <Connectors />
      <section className="card">
        <h2>Local companion</h2>
        <a href="#AI%20Assistant">Pair an Ollama device →</a>
      </section>
    </>
  );
}
export default function Home({ page }: { page: string }) {
  const google = useData("/google/status"),
    engine = useData<EngineSnapshot>("/engine"),
    ai = useData("/ai"),
    settings = useData("/settings"),
    status = useData("/status");
  const mutate = useMutation({
    mutationFn: async (body: any) => {
      if (body.confirm) {
        await api("/erase", body);
        clearLocalDrafts(true);
        sessionEnded();
      } else await api("/settings", body);
      await refresh();
    },
  });
  const err = [google, engine, ai, settings, status].find((q) => q.error);
  if (err) return <p role="alert">{err.error?.message}</p>;
  const g = google.data,
    a = ai.data,
    s = settings.data,
    sys = status.data,
    e = engine.data;
  if (!g || !e || !a || !s || !sys) return <p>Loading account…</p>;
  const count = (kind: string) =>
    e.items.filter((i) => i.kind === kind && i.state === "active").length;
  const health = (
    <section className="card">
      <h2 className="row">
        <Server size={18} /> System health
      </h2>
      <p>API & database · Online</p>
      {sys.budget.defer && (
        <p role="alert">
          Background mail and tasks deferred due to local resource thresholds.
        </p>
      )}
      <details>
        <summary>Usage today · UTC</summary>
        {Object.entries(sys.budget.limits).map(([k, v]) => (
          <p key={k}>
            {k} · {sys.budget.counters[k].toLocaleString()} /{" "}
            {Number(v).toLocaleString()}
          </p>
        ))}
        <small>
          Observed API and D1 activity, excluding metering overhead. Thresholds
          control background processing. Check Cloudflare for account totals.
        </small>
      </details>
      <p>
        Scheduler · {date(sys.scheduler?.at)}{" "}
        {sys.scheduler?.failed?.join(", ")}
      </p>
      <p>
        {sys.services?.map(
          (job: { name: string; state: string; at: number }) => (
            <span className="block" key={job.name}>
              {job.name} · {job.state} · {date(job.at)}
              {Date.now() - job.at > 2100000 ? " · stale" : ""}
            </span>
          ),
        )}
      </p>
      <p>
        Pending jobs · {sys.pending} · {s.mode} mode
      </p>
      <p>
        Gmail ·{" "}
        {g.error ||
          (g.email ? "Last synced " + date(g.lastSync) : "Disconnected")}
      </p>
      <p>
        Local AI · {a.online ? "Online" : a.paired ? "Offline" : "Not paired"}
      </p>
      <p>
        Workers AI · {a.cloud && s.cloudAI ? "Enabled" : "Disabled"} · {a.used}/
        {a.limit} daily requests
      </p>
    </section>
  );
  return (
    <div className="home">
      {mutate.error && <p role="alert">{mutate.error.message}</p>}
      {page === "Command Center" ? (
        <>
          {!g.email ? (
            <section className="intro card">
              <article>
                <h2>Welcome to MailOS</h2>
                <p>
                  Connect your inbox to start your first briefing. You control
                  what your agents can do.
                </p>
                <a className="btn primary" href="#Integrations">
                  Set up Gmail <ArrowRight />
                </a>
              </article>
              <Orbit />
            </section>
          ) : (
            <section className="card">
              <h2>Today’s briefing</h2>
              <p>
                {g.email} · {e.stats.decisions} items need review.{" "}
                {count("task")} tasks are open.
              </p>
              {e.items
                .filter((i) => i.due && i.state === "active")
                .sort((a, b) => a.due! - b.due!)
                .slice(0, 4)
                .map((i) => (
                  <a key={i.id} href="#Tasks">
                    {date(i.due!)} · {i.title}
                  </a>
                ))}
              <p>
                Inbox decisions today ·{" "}
                {
                  e.activity.filter(
                    (x) =>
                      x.agent === "Inbox" &&
                      new Date(x.at).toDateString() ===
                        new Date().toDateString(),
                  ).length
                }{" "}
                in recent activity
              </p>
              <p>
                Open opportunities ·{" "}
                {
                  e.items.filter(
                    (i) => i.kind === "opportunity" && i.state === "review",
                  ).length
                }{" "}
                · Overdue commitments ·{" "}
                {
                  e.items.filter(
                    (i) =>
                      i.kind === "commitment" &&
                      i.state === "review" &&
                      i.due &&
                      i.due < Date.now(),
                  ).length
                }
              </p>
              {g.scopes.includes("calendar") && <Meetings />}
              <a href="#Calendar">Check upcoming meetings →</a>
            </section>
          )}
          <div className="metrics">
            {(
              [
                ["Attention Center", e.stats.decisions, Bell],
                ["Tasks", count("task"), SquareCheckBig],
                ["Workflows", count("workflow"), Workflow],
                ["Smart Inbox", g.email ? "Open" : "Not linked", Inbox],
              ] as const
            ).map(([name, value, Icon]) => (
              <a href={"#" + name} className="card" key={name}>
                <article>
                  <Icon size={19} />
                  <strong>{value}</strong>
                  <p>{name}</p>
                </article>
              </a>
            ))}
          </div>
          <form
            className="card row"
            onSubmit={(ev) => {
              ev.preventDefault();
              passQuestion(
                String(new FormData(ev.currentTarget).get("question")),
              );
              location.hash = "AI Assistant";
            }}
          >
            <input
              type="text"
              aria-label="Ask about your inbox"
              name="question"
              required
              maxLength={1200}
              placeholder="Ask about your inbox…"
            />
            <button className="btn primary">
              Review <ArrowUp />
            </button>
          </form>
          <Modes page={page} />
          <BriefPanel />
          <Setup />
          <div className="pair">
            {health}
            <section className="card">
              <h2>Recent activity</h2>
              {e.activity.slice(0, 4).map((x, i) => (
                <article key={i}>
                  {x.action}
                  <small>
                    {date(x.at)} · {x.result}
                  </small>
                </article>
              ))}
              {!e.activity.length && <p>No activity yet.</p>}
              <a href="#Agent%20Activity">View activity →</a>
            </section>
          </div>
        </>
      ) : page === "Integrations" ? (
        <Integrations google={g} />
      ) : page === "Settings" ? (
        <>
          <Modes page={page} />
          <BriefPanel configure />
          <section className="card">
            <h2>Processing preferences</h2>
            <p>
              Cloud processing requires a verified Workers AI binding and
              approval for each question. Input can include personal messages
              and saved preferences.
            </p>
            <label>
              <input
                type="checkbox"
                checked={s.cloudAI}
                disabled={!a.cloud || mutate.isPending}
                onChange={(ev) => mutate.mutate({ cloudAI: ev.target.checked })}
              />
              Allow cloud AI
            </label>
            <a href="#AI%20Memory">Manage saved preferences →</a>
            <a href="#Agent%20Control%20Center">
              Configure permissions and Shadow mode →
            </a>
            <a href="#Security">Privacy and data usage →</a>
          </section>
          {health}
        </>
      ) : (
        <>
          <section className="card">
            <h2 className="row">
              <ShieldCheck /> Privacy and data usage
            </h2>
            <p>
              MailOS processes Gmail headers, message text and attachment
              metadata to organize your mailbox and identify tasks. Optional
              scopes enable calendar events, contacts and Drive metadata. Cached
              records, prompts and Google tokens are encrypted in Cloudflare D1.
              Job status and timestamps remain readable.
            </p>
            <p>
              Assistant prompts may include up to five excerpts and eight
              preferences. Local inference forwards prompts to your paired
              computer. Cloud generation sends them to Workers AI only after
              consent. MailOS does not train models on your data.
            </p>
            <p>
              Assistant jobs expire after 24 hours and audit events after 90
              days via cron. Other data can persist until erased. Disconnect
              Google in Integrations and revoke access in your Google account.
              Erasure removes local workspace records, paired devices and jobs.
              It leaves provider data, usage counters and backups untouched.
            </p>
            <button
              className="btn"
              disabled={!s.paused || !!g.email}
              onClick={() =>
                prompt("Permanently erase this workspace? Type ERASE") ===
                  "ERASE" && mutate.mutate({ confirm: "ERASE" })
              }
            >
              Erase workspace
            </button>
            <small>
              Pause agents and disconnect Google first. Wait for in-flight
              actions to finish.
            </small>
          </section>
          <OwnerExport />
          {health}
        </>
      )}
    </div>
  );
}

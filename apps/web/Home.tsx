import { gmailIssue, hasGmail, needsGmailConsent } from "./googleAccess";
import { lazy as loadComponent, Suspense } from "react";
const Personal = loadComponent(() => import("./integrations/Personal"));
import { Connectors } from "./Connectors";
import Away from "./Away";
import DayPlan from "./DayPlan";
import Briefing from "./Briefing";
import Cleanup from "./Cleanup";
import Push from "./Push";
import Install from "./Install";
import Modes from "./Modes";
import { useQuery } from "@tanstack/react-query";
import { localTime, utcTime, day } from "./MailUtils";
function Meetings() {
  const zone = localStorage.getItem("mailos.zone") || "Asia/Kolkata";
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
import { useEffect, useRef, useState } from "react";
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
import { Orbit } from "./Brand";
import { api, refresh, refreshPaths, useData } from "./shared";
import Drive from "./Drive";
import type { EngineSnapshot } from "../api/enginePolicy";
const date = (n?: number) =>
  n ? new Date(n).toLocaleString() : "Not recorded";
function Members({ open }: { open: boolean }) {
  const [email, setEmail] = useState("");
  const list =
    useData<{ id: string; email: string; active: boolean; enabled: boolean }[]>(
      "/members",
    );
  const save = useMutation({
    mutationFn: async (
      data: { email: string } | { id: string; enabled: boolean },
    ) => {
      await api("/members", data);
      setEmail("");
      await list.refetch();
    },
  });
  return (
    <section className="card">
      <h2>Test users · {list.data?.length ?? 0}</h2>
      <p>
        {open
          ? "Anyone with the link can join with Google. You can also add a tester here or pause an existing account."
          : "Add each tester’s main Google address. If Google OAuth is in Testing, also add them under Audience → Test users."}{" "}
        No email is sent.
      </p>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ email: email.trim() });
        }}
      >
        <input
          required
          type="email"
          aria-label="Tester email"
          placeholder="tester@example.org"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <button className="btn primary" disabled={save.isPending}>
          Add tester
        </button>
      </form>
      {(save.error || list.error) && (
        <p role="alert">{save.error?.message || list.error?.message}</p>
      )}
      {list.data?.map((m) => (
        <div className="row" key={m.id}>
          <span className="break-all">
            {m.email} ·{" "}
            {m.enabled ? (m.active ? "Joined" : "Invited") : "Paused"}
          </span>
          <button
            className="btn"
            disabled={save.isPending}
            onClick={() => save.mutate({ id: m.id, enabled: !m.enabled })}
          >
            {m.enabled ? "Pause access" : "Restore access"}
          </button>
        </div>
      ))}
      <p>Sign out, then choose Continue with Google to open your own inbox.</p>
    </section>
  );
}
function Mailboxes({ email }: { email: string }) {
  const accounts = useData<{ id: string; email: string }[]>("/mailboxes");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    function focusAccounts() {
      if (location.hash === "#Integrations?section=accounts") {
        heading.current?.focus({ preventScroll: true });
        heading.current?.scrollIntoView({ block: "start" });
      }
    }
    focusAccounts();
    window.addEventListener("hashchange", focusAccounts);
    return () => window.removeEventListener("hashchange", focusAccounts);
  }, []);
  const action = useMutation({
    mutationFn: async (id: string) => {
      if (!id) {
        const result = await api("/signin", { add: true });
        location.assign(result.url);
        return;
      }
      await api("/mailboxes/switch", { id });
      sessionStorage.clear();
      location.reload();
    },
  });
  return (
    <section className="card">
      <h2 className="accounts-heading" ref={heading} tabIndex={-1}>
        Gmail accounts
      </h2>
      <p className="break-all">Using {email}</p>
      <p>
        Switching changes all Mailora tabs in this browser. Each account has its
        own inbox, drafts and scheduled sends. Signing out clears the list.
        Scheduled sends continue.
      </p>
      {accounts.data?.map((a) => (
        <div key={a.id}>
          <button
            className="btn break-all"
            disabled={action.isPending}
            onClick={() => action.mutate(a.id)}
          >
            Switch to {a.email}
          </button>
        </div>
      ))}
      <button
        className="btn"
        disabled={action.isPending}
        onClick={() => action.mutate("")}
      >
        Add Google account
      </button>
      <p>
        Choose your other Google account. Then select Connect Gmail above if
        needed.
      </p>
      {(accounts.error || action.error) && (
        <p role="alert">{(accounts.error || action.error)?.message}</p>
      )}
      {location.search.includes("signin=") && (
        <p role="alert">Account was not added. Please try again.</p>
      )}
    </section>
  );
}
function Integrations({ google: g }: { google: any }) {
  const session = useData("/session").data;
  const [scopes, set] = useState<string[]>(
    g.scopes.filter((x: string) =>
      ["calendar", "contacts", "drive"].includes(x),
    ),
  );
  const outcome = new URLSearchParams(location.search).get("gmail");
  const issue = gmailIssue(g, outcome);
  const changed =
    scopes.length !== g.scopes.filter((s: string) => s !== "gmail").length ||
    scopes.some((s) => !g.scopes.includes(s));
  const connected = hasGmail(g);
  const reconnect =
    needsGmailConsent(g) ||
    outcome === "offline" ||
    (!connected && outcome === "permissions");
  const request = useMutation({
    onError: async (_, action) => {
      if (action === "sync") await refreshPaths("/google/status");
    },
    mutationFn: async (action: string) => {
      const result = await api(
        "/google/" + (action === "reconnect" ? "connect" : action),
        action === "connect" || action === "reconnect"
          ? { scopes, reconnect: reconnect || action === "reconnect" }
          : action === "backfill"
            ? { enabled: !g.importing }
            : {},
      );
      if (result.url) location.assign(result.url);
      else await refresh();
    },
  });
  return (
    <>
      {connected && <Push enabled={g.push} fast={g.fast} watch={g.watch} />}
      {session?.admin && <Members open={!!session.selfSignup} />}
      {session?.admin && <Connectors />}
      {(!session?.admin || g.configured) && (
        <section className="card">
          <h2>Google Workspace</h2>
          <p>
            {connected ? g.email : "Gmail is disconnected"} · Last sync{" "}
            {date(g.lastSync)}
          </p>
          <p>
            Gmail access lets Mailora read, organize, draft and send email. Only
            enable additional permissions you need. Cached messages are
            encrypted on Cloudflare.{" "}
            <a href="/permissions">What each Google permission allows</a> ·{" "}
            <a href="/privacy">Privacy and deletion</a>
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
          {connected && (
            <div>
              <h3>Older mail</h3>
              <p>
                {g.complete
                  ? "Mailbox scan finished."
                  : g.restarted
                    ? "Google expired the previous page. Restarting the scan."
                    : g.importing
                      ? "Scanning during quiet syncs."
                      : "Scan is off."}{" "}
                {g.checked || 0} messages checked.
              </p>
              {!g.complete && (
                <>
                  <p>
                    Store older messages, including spam and trash, encrypted on
                    Cloudflare. The scan waits when the free budget runs low.
                    Pausing keeps saved mail.
                  </p>
                  <button
                    className="btn"
                    disabled={request.isPending}
                    onClick={() => request.mutate("backfill")}
                  >
                    {g.importing
                      ? "Pause older mail"
                      : g.checked
                        ? "Resume older mail"
                        : "Sync older mail"}
                  </button>
                </>
              )}
            </div>
          )}
          {!g.configured && (
            <p>
              Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and OWNER_EMAIL
              in Worker secrets. Register {location.origin}/api/google/callback
              as the redirect URI.
            </p>
          )}
          {!g.policyReviewed && (
            <p>
              Review Google’s user data and OAuth policies in docs/google.md
              before setting GOOGLE_POLICY_REVIEWED to true.
            </p>
          )}
          <div className="row">
            {g.email && !connected && (
              <p role="alert">
                Your Google account is signed in, but Gmail permission is
                missing. Reconnect Gmail with the same account.
              </p>
            )}
            {g.error && <p role="alert">{g.error}</p>}
            {connected && outcome === "partial" && (
              <p role="status">
                Gmail is connected. Some optional services were not approved.
                You can use your inbox without them.
              </p>
            )}
            {connected &&
              outcome === "sync" &&
              !request.isSuccess &&
              !g.error && (
                <p role="alert">
                  Gmail is connected, but the first sync failed. Try Sync now.
                </p>
              )}
            {connected && outcome === "deferred" && !request.isSuccess && (
              <p role="status">
                Gmail is connected. The daily usage limit has delayed the first
                sync.
              </p>
            )}
            {issue && <p role="alert">{issue}</p>}
            {connected && !changed && !reconnect ? (
              <a className="btn primary" href="#Smart%20Inbox">
                Open inbox
              </a>
            ) : (
              <button
                disabled={
                  !g.configured || !g.policyReviewed || request.isPending
                }
                className="btn primary"
                onClick={() => request.mutate("connect")}
              >
                {reconnect
                  ? "Reconnect Gmail"
                  : g.email
                    ? "Update permissions"
                    : "Connect Gmail"}
              </button>
            )}
            {g.email && (
              <>
                {connected && !reconnect && (
                  <>
                    <button
                      className="btn"
                      disabled={request.isPending}
                      onClick={() => request.mutate("sync")}
                    >
                      {request.isPending && request.variables === "sync"
                        ? "Syncing…"
                        : "Sync now"}
                    </button>
                    {!changed && g.configured && g.policyReviewed && (
                      <button
                        className="btn"
                        disabled={request.isPending}
                        onClick={() => request.mutate("reconnect")}
                      >
                        Reconnect Gmail
                      </button>
                    )}
                  </>
                )}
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
          {request.isSuccess &&
            request.variables === "sync" &&
            connected &&
            !g.error && (
              <p role="status">
                Sync finished. <a href="#Smart%20Inbox">View messages</a>
              </p>
            )}
          {request.error && <p role="alert">{request.error.message}</p>}
        </section>
      )}
      <Suspense fallback={<p>Loading file previews…</p>}>
        <Personal />
      </Suspense>
      {session?.email && <Mailboxes email={session.email} />}
      {connected && <Away />}
      {connected && <Cleanup />}
      {g.scopes.includes("drive") && <Drive />}
      {session?.admin && (
        <section className="card">
          <h2>Local companion</h2>
          <a href="#AI%20Assistant">Pair an Ollama device →</a>
        </section>
      )}
    </>
  );
}
function Connections() {
  const google = useData("/google/status");
  if (google.error)
    return (
      <section role="alert">
        {google.error.message}{" "}
        <button className="btn" onClick={() => void google.refetch()}>
          Retry
        </button>
      </section>
    );
  if (!google.data) return <p>Checking Google access…</p>;
  return (
    <div className="home">
      <Integrations google={google.data} />
    </div>
  );
}

export default function Home({ page }: { page: string }) {
  if (page === "Integrations") return <Connections />;
  return <Overview page={page} />;
}

function Overview({ page }: { page: string }) {
  const google = useData("/google/status"),
    engine = useData<EngineSnapshot>("/engine"),
    ai = useData("/ai"),
    settings = useData("/settings"),
    status = useData("/status");
  const mutate = useMutation({
    mutationFn: async (body: any) => {
      if (body.confirm) {
        await api("/erase", body);
        sessionStorage.clear();
        location.replace("/");
        location.reload();
      } else await api("/settings", body);
      await refresh();
    },
  });
  // Health data is optional for the dashboard. Keep permission checks tied
  // to their actual settings rather than substituting default values.
  const required = [google, settings];
  if (page === "Command Center") required.push(engine);
  if (page === "Settings") required.push(ai);
  const err = required.find((q) => q.error);
  if (err)
    return (
      <section className="card row">
        <p role="alert">{err.error?.message}</p>
        <button
          className="btn"
          disabled={err.isFetching}
          onClick={() => void err.refetch()}
        >
          Retry
        </button>
      </section>
    );
  const g = google.data,
    a = ai.data,
    s = settings.data,
    sys = status.data,
    e = engine.data;
  if (
    !g ||
    !s ||
    (page === "Command Center" && !e) ||
    (page === "Settings" && !a)
  )
    return (
      <p role="status">
        Opening your workspace. If this takes too long, refresh the page.
      </p>
    );
  const count = (kind: string) =>
    e?.items.filter((i) => i.kind === kind && i.state === "active").length;
  const unavailable = [status, ai].find((q) => q.error);
  const health =
    unavailable || !sys || !a ? (
      <section className="card">
        <h2>System health</h2>
        {unavailable ? (
          <div className="row">
            <p role="alert">{unavailable.error?.message}</p>
            <button
              className="btn"
              disabled={unavailable.isFetching}
              onClick={() => void unavailable.refetch()}
            >
              Retry
            </button>
          </div>
        ) : (
          <p role="status">Checking system health…</p>
        )}
      </section>
    ) : (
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
            Observed API and D1 activity, excluding metering overhead.
            Thresholds control background processing. Check Cloudflare for
            account totals.
          </small>
        </details>
        <p>
          Scheduler · {date(sys.scheduler?.at)}{" "}
          {sys.scheduler?.failed?.join(", ")}
        </p>
        <p>
          Pending jobs · {sys.pending} · {s.mode} mode
        </p>
        <p>
          Gmail ·{" "}
          {g.error ||
            (hasGmail(g) ? "Last synced " + date(g.lastSync) : "Disconnected")}
        </p>
        <p>
          Local AI · {a.online ? "Online" : a.paired ? "Offline" : "Not paired"}
        </p>
        <p>
          Workers AI · {a.cloud && s.cloudAI ? "Enabled" : "Disabled"} ·{" "}
          {a.used}/{a.limit} daily requests
        </p>
      </section>
    );
  return (
    <div className="home">
      {mutate.error && <p role="alert">{mutate.error.message}</p>}
      {page === "Command Center" && e ? (
        <>
          {!hasGmail(g) && (
            <section className="intro card">
              <article>
                <h2>Welcome to Mailora</h2>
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
          )}
          <div
            className="metrics"
            aria-label="Workspace shortcuts"
            role="group"
          >
            {(
              [
                ["Attention Center", e.stats.decisions, Bell],
                ["Tasks", count("task"), SquareCheckBig],
                ["Workflows", count("workflow"), Workflow],
                ["Smart Inbox", hasGmail(g) ? "Open" : "Connect", Inbox],
              ] as const
            ).map(([name, value, Icon]) => (
              <a href={"#" + name} className="card" key={name}>
                <span className="metric-label">
                  <Icon size={17} />
                  {name}
                </span>
                <strong>{value}</strong>
                <ArrowRight size={16} aria-hidden="true" />
              </a>
            ))}
          </div>
          {hasGmail(g) && (
            <section className="card daily-brief">
              <h2>Today’s briefing</h2>
              <p>
                {g.email} · {e.stats.decisions} items need review.{" "}
                {count("task")} tasks are open.
              </p>
              <div className="daily-plan">
                <DayPlan items={e.items} />
                <div className="daily-details">
                  {g.scopes.includes("calendar") && <Meetings />}
                  <a href="#Calendar">Check upcoming meetings →</a>
                  <div className="daily-summary">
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
                          (i) =>
                            i.kind === "opportunity" && i.state === "review",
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
                  </div>
                </div>
              </div>
            </section>
          )}
          {hasGmail(g) && <Briefing />}
          <form
            className="card row dashboard-question"
            onSubmit={(ev) => {
              ev.preventDefault();
              sessionStorage.setItem(
                "mailosQuestion",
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
            <button
              className={hasGmail(g) ? "btn primary" : "btn"}
              title="Review in AI Assistant"
            >
              Review <ArrowUp />
            </button>
          </form>
          <Modes page={page} />
          <div className="pair">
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
            {health}
          </div>
        </>
      ) : page === "Settings" && a ? (
        <>
          <Modes page={page} />
          <section className="card">
            <Install />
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
              Mailora processes Gmail headers, message text and attachment
              metadata to organize your mailbox and identify tasks. Optional
              scopes enable calendar events, contacts and Drive metadata. Cached
              records, prompts and Google tokens are encrypted in Cloudflare D1.
              Job status and timestamps remain readable.
            </p>
            <p>
              Assistant prompts may include up to five excerpts and eight
              preferences. Local inference forwards prompts to your paired
              computer. Cloud generation sends them to Workers AI only after
              consent. Mailora does not train models on your data.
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
          {health}
        </>
      )}
    </div>
  );
}

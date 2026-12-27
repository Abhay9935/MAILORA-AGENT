import Chime from "./Chime";
import { startMailChecks } from "./mailChecks";
import "./base.css";
import "./shell.css";
import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { QueryClientProvider, useMutation } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Inbox,
  Sparkles,
  Bell,
  SquareCheckBig,
  CalendarDays,
  Users,
  Network,
  BriefcaseBusiness,
  Handshake,
  Workflow,
  Zap,
  Bot,
  Activity,
  Newspaper,
  Brain,
  ChartColumn,
  Blocks,
  ShieldCheck,
  Settings,
  Search,
  Pause,
  Play,
  PanelLeft,
  LogOut,
  Sun,
  Moon,
  ChevronDown,
  Menu,
} from "lucide-react";
import { Brand } from "./Brand";
import {
  verifyIdleSession,
  watchInbox,
  client,
  api,
  refreshPaths,
  useData,
} from "./shared";
const Cover = lazy(() => import("./Cover"));
const Home = lazy(() => import("./Home"));
const Work = lazy(() => import("./Work")),
  Mail = lazy(() => import("./Mail")),
  Assistant = lazy(() => import("./Assistant"));
const groups = [
  [
    "Workspace",
    "Command Center",
    "Smart Inbox",
    "AI Assistant",
    "Attention Center",
    "Tasks",
    "Calendar",
  ],
  [
    "Relationships",
    "Contacts",
    "Relationship Graph",
    "Opportunities",
    "Commitments",
    "Subscription Manager",
  ],
  [
    "Automation",
    "Workflows",
    "Automations",
    "Agent Control Center",
    "Agent Activity",
    "AI Memory",
    "Analytics",
  ],
  ["System", "Integrations", "Security", "Settings"],
];
const pages = groups.flatMap((g) => g.slice(1));
const icons = [
  LayoutDashboard,
  Inbox,
  Sparkles,
  Bell,
  SquareCheckBig,
  CalendarDays,
  Users,
  Network,
  BriefcaseBusiness,
  Handshake,
  Newspaper,
  Workflow,
  Zap,
  Bot,
  Activity,
  Brain,
  ChartColumn,
  Blocks,
  ShieldCheck,
  Settings,
];
function current() {
  try {
    return (
      pages.find(
        (p) => p === decodeURIComponent(location.hash.slice(1).split("?")[0]),
      ) || pages[0]
    );
  } catch {
    return pages[0];
  }
}
function applyTheme(light: boolean) {
  document.documentElement.classList.toggle("light", light);
  const color = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (color) color.content = light ? "#F6F7FB" : "#0B0D12";
}

applyTheme(localStorage.theme !== "dark");

function Shell() {
  useEffect(watchInbox, []);
  const [page, set] = useState(current),
    [fold, toggle] = useState(false),
    [mobile, show] = useState(false),
    [query, search] = useState("");
  const palette = useRef<HTMLDialogElement>(null);
  const settings = useData("/settings");
  const session = useData("/session");
  const paused = settings.data?.paused;
  const alerts = useData("/google/status").data;
  const poll = !!(
    alerts?.push &&
    alerts.fast &&
    !paused &&
    !(alerts.watch > Date.now())
  );
  useEffect(() => {
    if (poll && session.data?.workspace)
      return startMailChecks(session.data.workspace);
  }, [poll, session.data?.workspace]);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const receive = (event: MessageEvent) => {
      if (event.data === "mailora-refresh")
        void client.invalidateQueries({ queryKey: ["/google/messages"] });
    };
    navigator.serviceWorker.addEventListener("message", receive);
    return () =>
      navigator.serviceWorker.removeEventListener("message", receive);
  }, []);
  const pause = useMutation({
    mutationFn: () => api("/settings", { paused: !paused }),
    onSuccess: () => refreshPaths("/settings", "/engine"),
  });
  function command() {
    search("");
    palette.current?.showModal();
  }
  useEffect(() => {
    function navigate() {
      set(current());
      show(false);
      palette.current?.close();
      window.scrollTo(0, 0);
    }
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        command();
      }
      if (e.key === "Escape") show(false);
    }
    window.addEventListener("hashchange", navigate);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("keydown", shortcut);
    };
  }, []);
  const [light, setLight] = useState(() =>
    document.documentElement.classList.contains("light"),
  );
  function toggleTheme() {
    const next = !light;
    setLight(next);
    applyTheme(next);
    localStorage.theme = next ? "light" : "dark";
  }
  function link(p: string) {
    const Icon = icons[pages.indexOf(p)];
    return (
      <a
        key={p}
        href={"#" + encodeURIComponent(p)}
        onClick={() => {
          show(false);
          palette.current?.close();
        }}
        aria-current={page === p ? "page" : undefined}
      >
        <Icon size={17} />
        {p}
      </a>
    );
  }
  return (
    <div
      className={"shell " + (fold ? "fold " : "") + (mobile ? "mobile" : "")}
    >
      {mobile && (
        <button
          className="shade"
          aria-label="Close navigation"
          onClick={() => show(false)}
        />
      )}
      <aside className="sidebar">
        <Brand />
        <small className="px-3 break-all">
          {session.data?.email ? (
            <a href="#Integrations" title="Manage Gmail accounts">
              {session.data.email} · Accounts
            </a>
          ) : (
            "Administrator"
          )}
        </small>
        <nav>
          {groups.map(([g, ...links]) => (
            <details key={g} open>
              <summary>
                {g}
                <ChevronDown size={14} />
              </summary>
              {links.map(link)}
            </details>
          ))}
        </nav>
        <button
          onClick={async () => {
            await api("/logout", {});
            sessionStorage.clear();
            location.replace("/");
            location.reload();
          }}
        >
          <LogOut size={17} />
          Sign out
        </button>
      </aside>
      <div className="workspace">
        <header className="bar">
          <button
            className="desktop"
            aria-label="Collapse sidebar"
            onClick={() => toggle(!fold)}
          >
            <PanelLeft />
          </button>
          <button
            className="small"
            aria-label="Navigation"
            onClick={() => show(true)}
          >
            <Menu />
          </button>
          <button className="find" aria-label="Search pages" onClick={command}>
            <Search />
            <span>Go to…</span>
            <kbd>⌘ K</kbd>
          </button>
          <button aria-label="Change theme" onClick={toggleTheme}>
            {light ? <Moon /> : <Sun />}
          </button>
          <button
            className="btn"
            disabled={!settings.data || pause.isPending}
            onClick={() => {
              if (
                !paused ||
                confirm("Resume automation and pending deliveries?")
              )
                pause.mutate();
            }}
          >
            {paused ? <Play /> : <Pause />}
            {paused ? "Resume" : "Pause"} <span>agents</span>
          </button>
        </header>
        <main className="content">
          <h1>{page}</h1>
          {paused && (
            <p role="status">
              Agents paused, including automatic replies · In-flight requests
              may finish.
            </p>
          )}
          {(pause.error || settings.error) && (
            <p role="alert">{(pause.error || settings.error)?.message}</p>
          )}
          <div hidden={page !== "Integrations"}>
            <Chime active={!!alerts?.push && !paused} />
          </div>
          <Suspense fallback={<p>Loading workspace…</p>}>
            {[
              "Smart Inbox",
              "Calendar",
              "Contacts",
              "Relationship Graph",
              "Subscription Manager",
            ].includes(page) ? (
              <Mail page={page} />
            ) : ["AI Assistant", "AI Memory"].includes(page) ? (
              <Assistant page={page} />
            ) : [
                "Command Center",
                "Settings",
                "Security",
                "Integrations",
              ].includes(page) ? (
              <Home page={page} />
            ) : (
              <Work page={page} />
            )}
          </Suspense>
        </main>
      </div>
      <dialog className="palette" ref={palette} aria-label="Command palette">
        <input
          placeholder="Go to a page…"
          aria-label="Page name"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") palette.current?.querySelector("a")?.click();
          }}
        />
        {pages
          .filter((p) => p.toLowerCase().includes(query.toLowerCase()))
          .map(link)}
        <button className="btn" onClick={() => palette.current?.close()}>
          Close
        </button>
      </dialog>
    </div>
  );
}
// Strip the short-lived fragment before fetching the session. Only the
// signed-out cover may start a second Google challenge.
const arrival =
  location.origin === "https://mailora-secondary.edgeone.dev"
    ? /^#route=([0-9a-f]{64})$/.exec(location.hash)?.[1]
    : undefined;
if (arrival) history.replaceState(null, "", "/");
function App() {
  useEffect(() => {
    const timer = setInterval(verifyIdleSession, 120000);
    return () => clearInterval(timer);
  }, []);
  const session = useData("/session");
  if (session.error)
    return (
      <p role="alert">
        Your workspace is temporarily unavailable. Check your connection and
        reload.
      </p>
    );
  if (!session.data)
    return (
      <div className="cover">
        <Brand />
      </div>
    );
  return session.data.authenticated ? (
    <Shell />
  ) : (
    <Suspense
      fallback={
        <div className="cover">
          <Brand />
        </div>
      }
    >
      <Cover
        ticket={arrival}
        google={session.data.google}
        selfSignup={session.data.selfSignup}
      />
    </Suspense>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);

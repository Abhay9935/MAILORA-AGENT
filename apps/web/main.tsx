import Chime from "./Chime";
import { startMailChecks } from "./mailChecks";
import "./base.css";
import "./shell.css";
import { createRoot } from "react-dom/client";
import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  lazy,
  Suspense,
} from "react";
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
  X,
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
// Keep stable deep links and command-search results, but put alternate views
// beside the primary workflow rather than repeating them in the sidebar.
const relatedViews = [
  ["Contacts", "Relationship Graph"],
  ["Attention Center", "Commitments", "Opportunities"],
  ["Agent Activity", "Analytics"],
  ["AI Assistant", "AI Memory"],
];
const secondaryViews = new Set(relatedViews.flatMap((group) => group.slice(1)));
const shortcuts = [
  ["Command Center", "Home"],
  ["Smart Inbox", "Inbox"],
  ["AI Assistant", "Assistant"],
  ["Calendar", "Calendar"],
];
// Include the labels shown outside the sidebar without changing saved routes.
const aliases: Record<string, string[]> = {
  "Command Center": ["home", "dashboard", "briefing"],
  "AI Memory": ["reply preferences & memory", "saved preferences"],
  "Attention Center": ["review proposals"],
  Integrations: ["manage accounts", "connect gmail", "connections"],
  Security: ["privacy and data usage", "erase workspace"],
  Automations: ["subject rules"],
  Workflows: ["scheduled tasks"],
  Settings: ["personal mode", "priority reminders"],
};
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
  const drawer = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  function openMenu(event: React.MouseEvent<HTMLButtonElement>) {
    opener.current = event.currentTarget;
    show(true);
  }
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(page);
  useLayoutEffect(() => {
    document.title = page + " · Mailora";
    const active = document.querySelector<HTMLAnchorElement>(
      "#sidebar nav a[aria-current]",
    );
    const group = active?.closest("details");
    if (group && !group.open) group.open = true;
    if (active && !mobile && !fold) active.scrollIntoView({ block: "nearest" });
  }, [page, mobile, fold]);
  useLayoutEffect(() => {
    if (previous.current !== page) {
      heading.current?.focus({ preventScroll: true });
      previous.current = page;
    }
  }, [page]);
  useLayoutEffect(() => {
    if (!mobile) {
      opener.current?.focus({ preventScroll: true });
      opener.current = null;
      return;
    }
    const dialog = drawer.current!;
    const desktop = matchMedia("(min-width: 1101px)");
    const dismiss = () => show(false);
    desktop.addEventListener("change", dismiss);
    dialog.showModal();
    return () => {
      desktop.removeEventListener("change", dismiss);
      dialog.close();
    };
  }, [mobile]);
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
  const logout = useMutation({
    mutationFn: () => api("/logout", {}),
    onSuccess: () => {
      sessionStorage.clear();
      location.replace("/");
      location.reload();
    },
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
        if (!document.querySelector("dialog[open]")) command();
      }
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
  const term = query.trim().toLowerCase();
  const accountsRoute = "#Integrations?section=accounts";
  function link(p: string, section = false) {
    const Icon = icons[pages.indexOf(p)];
    const accounts =
      !section &&
      p === "Integrations" &&
      session.data?.email &&
      term.includes("account");
    return (
      <a
        key={p}
        href={accounts ? accountsRoute : "#" + encodeURIComponent(p)}
        onClick={() => {
          show(false);
          palette.current?.close();
        }}
        aria-current={
          page === p
            ? "page"
            : section &&
                relatedViews.some(
                  ([parent, ...children]) =>
                    parent === p && children.includes(page),
                )
              ? "location"
              : undefined
        }
      >
        <Icon size={17} />
        {p}
      </a>
    );
  }
  const matches = pages.filter((p) => p.toLowerCase().includes(term));
  for (const page of pages) {
    if (
      !matches.includes(page) &&
      aliases[page]?.some((name) => name.includes(term))
    )
      matches.push(page);
  }
  function moveResult(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const dialog = event.currentTarget;
    const links = Array.from(dialog.querySelectorAll("a"));
    if (!links.length || event.target instanceof HTMLButtonElement) return;
    event.preventDefault();
    const input = dialog.querySelector("input");
    if (!input) return;
    const targets = [input, ...links];
    const index = targets.findIndex((el) => el === event.target);
    const next = index + (event.key === "ArrowDown" ? 1 : -1);
    targets[(next + targets.length) % targets.length].focus();
  }
  const views = relatedViews.find((group) => group.includes(page));
  const sidebar = (
    <aside id="sidebar" className="sidebar">
      <div className="sidebar-top">
        <Brand />
        {mobile && (
          <button aria-label="Close navigation" onClick={() => show(false)}>
            <X size={20} />
          </button>
        )}
      </div>
      <small className="workspace-account">
        {session.data?.email ? (
          <a
            onClick={() => show(false)}
            href={accountsRoute}
            title="Manage Gmail accounts"
          >
            <span className="account-email">{session.data.email}</span>
            <span className="account-action">Manage accounts</span>
          </a>
        ) : (
          "Administrator"
        )}
      </small>
      <nav aria-label="All pages">
        {groups.map(([g, ...links]) => (
          <details key={g} open>
            <summary>
              {g}
              <ChevronDown size={14} />
            </summary>
            {links
              .filter((p) => !secondaryViews.has(p))
              .map((p) => link(p, true))}
          </details>
        ))}
      </nav>
      {logout.error && (
        <p role="alert" className="logout-error">
          {logout.error.message}
        </p>
      )}
      <button disabled={logout.isPending} onClick={() => logout.mutate()}>
        <LogOut size={17} />
        {logout.isPending ? "Signing out…" : "Sign out"}
      </button>
    </aside>
  );
  return (
    <div className={fold ? "shell fold" : "shell"}>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          heading.current?.focus();
          heading.current?.scrollIntoView({ block: "start" });
        }}
      >
        Skip to main content
      </a>
      {mobile ? (
        <dialog
          className="drawer"
          ref={drawer}
          aria-label="Navigation"
          onCancel={(event) => {
            event.preventDefault();
            show(false);
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) show(false);
          }}
        >
          {sidebar}
        </dialog>
      ) : (
        sidebar
      )}
      <div className="workspace">
        <header className="bar">
          <button
            className="desktop"
            aria-label={fold ? "Expand sidebar" : "Collapse sidebar"}
            aria-controls="sidebar"
            aria-expanded={!fold}
            onClick={() => toggle(!fold)}
          >
            <PanelLeft />
          </button>
          <button
            className="small"
            aria-label="Navigation"
            aria-haspopup="dialog"
            aria-expanded={mobile}
            onClick={openMenu}
          >
            <Menu />
          </button>
          <button
            className="find"
            aria-label="Search pages"
            aria-keyshortcuts="Control+k Meta+k"
            onClick={command}
          >
            <Search />
            <span>Search pages</span>
            <kbd
              aria-hidden="true"
              data-shortcut={
                /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K"
              }
            />
          </button>
          <button
            title={light ? "Switch to dark theme" : "Switch to light theme"}
            aria-label="Change theme"
            aria-pressed={!light}
            onClick={toggleTheme}
          >
            {light ? <Moon /> : <Sun />}
          </button>
          <button
            className="btn"
            title={
              paused
                ? "Resume agents and pending deliveries"
                : "Pause agents and pending deliveries"
            }
            aria-label={paused ? "Resume agents" : "Pause agents"}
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
        <main className="content" id="main-content">
          <h1 ref={heading} tabIndex={-1}>
            {page}
          </h1>
          {views && (
            <nav className="row" aria-label="Related views">
              {views.map((view) => (
                <a
                  className="btn"
                  key={view}
                  href={"#" + encodeURIComponent(view)}
                  aria-current={page === view ? "page" : undefined}
                >
                  {view === "AI Memory" ? "Reply preferences & memory" : view}
                </a>
              ))}
            </nav>
          )}
          {paused && (
            <p role="status" className="pause-note">
              Agents paused, including automatic replies and pending deliveries.
              In-flight requests may finish.
            </p>
          )}
          {(pause.error || settings.error) && (
            <p role="alert">{(pause.error || settings.error)?.message}</p>
          )}
          <div hidden={page !== "Integrations"}>
            <Chime active={!!alerts?.push && !paused} />
          </div>
          <Suspense fallback={<p role="status">Loading workspace…</p>}>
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
        <nav className="quick-nav" aria-label="Quick access">
          {shortcuts.map(([route, label]) => {
            const Icon = icons[pages.indexOf(route)];
            return (
              <a
                key={route}
                href={"#" + encodeURIComponent(route)}
                aria-current={page === route ? "page" : undefined}
                onClick={() => {
                  if (page === route) window.scrollTo(0, 0);
                }}
              >
                <Icon size={20} />
                {label}
              </a>
            );
          })}
          <button
            aria-haspopup="dialog"
            aria-expanded={mobile}
            onClick={openMenu}
          >
            <Menu size={20} />
            Menu
          </button>
        </nav>
      </div>
      <dialog
        className="palette"
        ref={palette}
        aria-label="Command palette"
        onKeyDown={moveResult}
      >
        <input
          placeholder="Go to a page…"
          aria-label="Page name"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") palette.current?.querySelector("a")?.click();
          }}
        />
        <div className="palette-results" key={term}>
          {!matches.length && (
            <p role="status">No matching pages. Try another name.</p>
          )}
          {matches.map((p) => link(p))}
        </div>
        <div className="palette-footer">
          <small>↑ ↓ to choose · Enter to open</small>
          <button className="btn" onClick={() => palette.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </div>
  );
}
function App() {
  useEffect(() => {
    const timer = setInterval(verifyIdleSession, 120000);
    return () => clearInterval(timer);
  }, []);
  const session = useData("/session");
  if (session.error)
    return (
      <main className="session-error">
        <section className="card">
          <Brand />
          <h1>Unable to open Mailora</h1>
          <p role="alert">
            Cannot reach Mailora. Check your connection and try again.
          </p>
          <button
            className="btn primary"
            disabled={session.isFetching}
            onClick={() => void session.refetch()}
          >
            {session.isFetching ? "Retrying…" : "Try again"}
          </button>
        </section>
      </main>
    );
  if (!session.data)
    return (
      <div className="cover" role="status" aria-label="Loading Mailora">
        <Brand />
      </div>
    );
  return session.data.authenticated ? (
    <Shell />
  ) : (
    <Suspense
      fallback={
        <div className="cover" role="status" aria-label="Loading Mailora">
          <Brand />
        </div>
      }
    >
      <Cover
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

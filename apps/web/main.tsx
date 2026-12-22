import { useSession } from "./useSession";
import { preference, remember, sessionEnded } from "./deviceStorage";
import { Installation, UpdateNotice, Connection } from "./Pwa";
import { PushPreferences } from "./PushPreferences";
import { OfflineDrafts, clearLocalDrafts } from "./OfflineDrafts";
import { WorkspaceResults } from "./WorkspaceResults";
import "./device.css";
import Unified from "./Unified";
import Subscriptions from "./Subscriptions";
import PeopleInsights from "./PeopleInsights";
import "./base.css";
import "./shell.css";
import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { QueryClientProvider, useMutation } from "@tanstack/react-query";
import {
  Smartphone,
  LayoutDashboard,
  Mails,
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
import Cover, { Brand } from "./Cover";
import { client, api, refresh, useData } from "./shared";
import Home from "./Home";
const Work = lazy(() => import("./Work")),
  Mail = lazy(() => import("./Mail")),
  Assistant = lazy(() => import("./Assistant"));
const groups = [
  [
    "Workspace",
    "Command Center",
    "Smart Inbox",
    "Unified Inbox",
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
  ["System", "Integrations", "Security", "Settings", "Device"],
];
const pages = groups.flatMap((g) => g.slice(1));
const icons = [
  LayoutDashboard,
  Inbox,
  Mails,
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
  Smartphone,
];
function current() {
  if (location.hash.startsWith("#share=")) return "Device";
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
function App() {
  const session = useSession();
  const [online, connected] = useState(navigator.onLine);
  const authenticated = !!session.data?.authenticated;
  const offline = !online || !!session.error;
  useEffect(() => {
    function change() {
      connected(navigator.onLine);
      if (navigator.onLine)
        void client.invalidateQueries({ queryKey: ["/session"] });
    }
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    return () => {
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
    };
  }, []);
  const [page, set] = useState(() =>
      !navigator.onLine ? "Device" : current(),
    ),
    [fold, toggle] = useState(false),
    [mobile, show] = useState(false),
    [query, search] = useState("");
  const palette = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  useEffect(() => {
    function signOut(event: StorageEvent) {
      if (event.key !== "mailos.signed-out") return;
      // Keep the mounted session observer attached while invalidating private data.
      void client.cancelQueries();
      client.removeQueries({
        predicate: (query) => query.queryKey[0] !== "/session",
      });
      client.setQueryData(["/session"], { authenticated: false });
      palette.current?.close();
      search("");
      show(false);
    }
    window.addEventListener("storage", signOut);
    return () => window.removeEventListener("storage", signOut);
  }, []);
  useEffect(() => {
    if (!mobile || !drawer.current) return;
    const active = drawer.current.querySelector<HTMLElement>("a[aria-current]");
    (active?.offsetWidth
      ? active
      : drawer.current.querySelector("summary")
    )?.focus();
    const media = matchMedia("(max-width:900px)");
    const reset = () => show(false);
    media.addEventListener("change", reset);
    const button = trigger.current;
    return () => {
      media.removeEventListener("change", reset);
      button?.focus({ preventScroll: true });
    };
  }, [mobile]);
  useEffect(() => {
    if (!authenticated) {
      palette.current?.close();
      search("");
      show(false);
    }
  }, [authenticated]);
  const settings = useData("/settings", authenticated);
  const paused = settings.data?.paused;
  const pause = useMutation({
    mutationFn: () => api("/settings", { paused: !paused }),
    onSuccess: () => refresh(),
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
      if (
        authenticated &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        command();
      }
      if (e.key === "Escape") show(false);
      if (mobile && e.key === "Tab" && !palette.current?.open) {
        const links = Array.from(
          drawer.current?.querySelectorAll<HTMLElement>("a,summary,button") ??
            [],
        ).filter((el) => el.offsetWidth);
        if (document.activeElement === (e.shiftKey ? links[0] : links.at(-1))) {
          e.preventDefault();
          (e.shiftKey ? links.at(-1) : links[0])?.focus();
        }
      }
    }
    window.addEventListener("hashchange", navigate);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("keydown", shortcut);
    };
  }, [authenticated, mobile]);
  const [light, theme] = useState(() => preference("theme") === "light");
  useEffect(() => {
    document.documentElement.classList.toggle("light", light);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", light ? "#f6f7fb" : "#0b0d12");
    remember("theme", light ? "light" : "dark");
  }, [light]);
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
  const [logoutError, report] = useState("");
  const device = page === "Device" || (!authenticated && offline);
  return (
    <>
      <UpdateNotice />
      <Connection offline={offline} />
      {!authenticated &&
        !offline &&
        (session.data ? (
          <Cover />
        ) : (
          <div className="cover">
            <Brand />
            <p role="status">Checking your session…</p>
          </div>
        ))}
      <div
        hidden={!authenticated && !offline}
        className={
          "shell " +
          (fold || !authenticated ? "fold " : "") +
          (mobile ? "mobile" : "")
        }
      >
        {authenticated && (
          <>
            {mobile && (
              <button
                className="shade"
                tabIndex={-1}
                aria-label="Close navigation"
                onClick={() => show(false)}
              />
            )}
            <aside
              className="sidebar"
              ref={drawer}
              aria-label="Workspace navigation"
              id="sidebar"
            >
              <Brand />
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
              {logoutError && <p role="alert">{logoutError}</p>}
              <button
                onClick={async () => {
                  if (
                    document.querySelector('[data-unsaved-draft="true"]') &&
                    !confirm("Discard unsaved edits and sign out?")
                  )
                    return;
                  try {
                    await api("/logout", {});
                  } catch {
                    report(
                      "Sign-out could not be confirmed. Reconnect and try again.",
                    );
                    return;
                  }
                  clearLocalDrafts();
                  sessionEnded();
                }}
              >
                <LogOut size={17} />
                Sign out
              </button>
            </aside>
            <nav aria-label="Quick navigation" className="device-tabs">
              {[
                ["Command Center", "Home"],
                ["Smart Inbox", "Inbox"],
                ["Tasks", "Tasks"],
                ["Device", "Device"],
              ].map(([p, label]) => {
                const Icon = icons[pages.indexOf(p)];
                return (
                  <a
                    key={p}
                    href={"#" + encodeURIComponent(p)}
                    aria-current={page === p ? "page" : undefined}
                  >
                    <Icon size={19} />
                    {label}
                  </a>
                );
              })}
            </nav>
          </>
        )}
        <div className="workspace">
          {authenticated && (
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
                ref={trigger}
                aria-expanded={mobile}
                aria-controls="sidebar"
                onClick={() => show(true)}
              >
                <Menu />
              </button>
              <button
                className="find"
                aria-label="Search pages ⌘ K"
                aria-keyshortcuts="Control+k Meta+k"
                onClick={command}
              >
                <Search />
                <span>Search pages</span>
                <kbd aria-hidden="true">⌘ K</kbd>
              </button>
              <button aria-label="Change theme" onClick={() => theme(!light)}>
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
          )}
          <main className="content">
            <h1 key={page}>{device ? "Device" : page}</h1>
            {session.error && (
              <button className="btn" onClick={() => void session.refetch()}>
                Retry connection
              </button>
            )}
            {authenticated && (
              <>
                {paused && (
                  <p role="status">
                    Agents paused · In-flight requests may finish.
                  </p>
                )}
                {(pause.error || settings.error) && (
                  <p role="alert">{(pause.error || settings.error)?.message}</p>
                )}
              </>
            )}
            <div className="device-grid" hidden={!device}>
              <Installation />
              <OfflineDrafts authenticated={authenticated && !offline} />
              {authenticated && device && !offline && <PushPreferences />}
            </div>
            {!device && authenticated && (
              <Suspense fallback={<p>Loading workspace…</p>}>
                {page === "Subscription Manager" && <Subscriptions />}
                {["Contacts", "Relationship Graph"].includes(page) && (
                  <PeopleInsights key={page} page={page} />
                )}
                {page === "Unified Inbox" ? (
                  <Unified />
                ) : [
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
            )}
          </main>
        </div>
        <dialog className="palette" ref={palette} aria-label="Command palette">
          <input
            placeholder="Find a page, task or recent email…"
            aria-label="Page name"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter")
                palette.current?.querySelector("a")?.click();
            }}
          />
          {pages
            .filter((p) => p.toLowerCase().includes(query.toLowerCase()))
            .map(link)}
          {authenticated && query.trim().length >= 2 && (
            <WorkspaceResults
              query={query}
              close={() => palette.current?.close()}
            />
          )}
          <button className="btn" onClick={() => palette.current?.close()}>
            Close
          </button>
        </dialog>
      </div>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);

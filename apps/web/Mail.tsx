import {
  gmailIssue,
  hasGmail,
  needsGmailConsent,
  type GoogleStatus,
} from "./googleAccess";
import { link, inboxRank, signalsFor } from "../attention";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Offline } from "./offline/Offline";
import Relationships from "./relationships/Relationships";
import Attachment from "./Attachment";
import MailBody from "./MailBody";
import { MessageRow } from "./MessageRow";
import {
  inFolder,
  matchesTerm,
  type Message,
  type SenderHabit,
} from "./mailList";
import MessageHelp from "./MessageHelp";
import { useState, useEffect, useMemo, useRef } from "react";
import {
  ArrowUpRight,
  ArrowDownLeft,
  Archive,
  ArrowLeft,
  Star,
  MailOpen,
  Plus,
  RefreshCw,
  Reply,
  ReplyAll,
  Forward,
  Trash2,
  Search,
  Tag,
} from "lucide-react";
import { api, useData, refreshPaths } from "./shared";
import { Calendar } from "./MailCalendar";
import { Compose, empty, type Draft } from "./MailCompose";
import { addresses } from "./MailUtils";
import { classify, type EngineSnapshot } from "../api/enginePolicy";

const folders = {
  INBOX: "Inbox",
  SNOOZED: "Snoozed",
  STARRED: "Starred",
  IMPORTANT: "Important",
  UNREAD: "Unread",
  SENT: "Sent",
  DRAFT: "Drafts",
  ARCHIVE: "Archive",
  SPAM: "Spam",
  TRASH: "Trash",
  ALL: "All mail",
  OUTBOX: "Outbox",
};
const outbox = () =>
  new URLSearchParams(location.hash.split("?")[1]).get("folder") === "outbox";
const source = () =>
  new URLSearchParams(location.hash.split("?")[1]).get("message") || "";
const date = (t: number) => new Date(t).toLocaleString();
export default function Mail({ page }: { page: string }) {
  const status = useData<GoogleStatus>("/google/status");
  const connect = useMutation({
    mutationFn: async () => {
      const scopes =
        status.data?.scopes.filter((s) =>
          ["calendar", "contacts", "drive"].includes(s),
        ) ?? [];
      const result = await api("/google/connect", {
        scopes,
        reconnect: needsGmailConsent(status.data),
      });
      if (result.url) location.assign(result.url);
      else if (result.connected) await status.refetch();
      else throw new Error("Gmail connection did not start. Please try again.");
    },
  });
  const outcome = new URLSearchParams(location.search).get("gmail");
  const issue = status.data && gmailIssue(status.data, outcome);
  const calendar = page === "Calendar";
  const allowed = calendar
    ? status.data?.scopes.includes("calendar")
    : hasGmail(status.data);
  if (status.isPending || (!allowed && status.isFetching))
    return <p>Checking Google access…</p>;
  if (!status.data || !allowed)
    return (
      <section className="card mx">
        <h2>{calendar ? "Connect Google Calendar" : "Check Gmail access"}</h2>
        <p>
          {status.error?.message ||
            (calendar
              ? "Enable Calendar in Google Workspace under Integrations."
              : issue ||
                (needsGmailConsent(status.data)
                  ? "Gmail permission is missing or expired. Reconnect using the same Google account."
                  : "You’re signed in to Mailora. Connect Gmail to load your inbox."))}
        </p>
        {!calendar &&
          status.data?.configured &&
          status.data.policyReviewed &&
          !status.error && (
            <>
              <p>
                Mailora needs permission to read, organize, draft and send
                email. Cached messages are encrypted on Cloudflare.{" "}
                <a href="/permissions">Google permissions</a> ·{" "}
                <a href="/privacy">Privacy and deletion</a>
              </p>
              <button
                className="btn primary"
                disabled={connect.isPending}
                onClick={() => connect.mutate()}
              >
                {connect.isPending
                  ? "Opening Google…"
                  : needsGmailConsent(status.data) || !!issue
                    ? "Reconnect Gmail"
                    : "Connect Gmail"}
              </button>
              {connect.error && <p role="alert">{connect.error.message}</p>}
            </>
          )}
        <div className="row">
          <a className="btn" href="#Integrations">
            Manage connections →
          </a>
          <button className="btn" onClick={() => void status.refetch()}>
            Check access again
          </button>
        </div>
      </section>
    );
  if (page === "Calendar") return <Calendar />;
  return (
    <>
      {issue && (
        <section role="alert" className="card">
          {issue} <a href="#Integrations">Manage connections</a>
        </section>
      )}
      {needsGmailConsent(status.data) && (
        <section className="card" role="alert">
          Gmail needs permission to sync. Saved messages may be out of date.{" "}
          <a href="#Integrations">Reconnect Gmail</a>
        </section>
      )}
      <Mailbox
        key={page}
        page={page}
        owner={status.data.email!}
        contacts={status.data.scopes.includes("contacts")}
      />
    </>
  );
}
function Mailbox({
  page,
  owner,
  contacts,
}: {
  page: string;
  owner: string;
  contacts: boolean;
}) {
  const {
    data = [],
    error,
    isPending,
  } = useData<Message[]>("/google/messages");
  const [draft, compose] = useState<Draft>();
  const [notice, notify] = useState("");
  return (
    <section className="mx">
      {notice && (
        <p role="status">
          {notice}{" "}
          <a href="#Smart%20Inbox?folder=outbox">
            Review or cancel pending mail →
          </a>
        </p>
      )}
      {page !== "Smart Inbox" && error && <p role="alert">{error.message}</p>}
      {page !== "Smart Inbox" && isPending && (
        <p role="status">Loading messages…</p>
      )}
      {page === "Contacts" || page === "Relationship Graph" ? (
        <Relationships
          graph={page === "Relationship Graph"}
          mail={data}
          owner={owner}
          google={contacts}
          write={(to) => compose({ ...empty, to })}
        />
      ) : page === "Smart Inbox" ? (
        <>
          <Inbox owner={owner} data={data} compose={compose} />
        </>
      ) : (
        !error && !isPending && <Groups data={data} />
      )}
      {draft && (
        <Compose
          initial={draft}
          contacts={contacts}
          close={() => compose(undefined)}
          notify={notify}
        />
      )}
    </section>
  );
}
function refreshMailbox() {
  return refreshPaths("/google/messages", "/engine");
}
function Groups({ data }: { data: Message[] }) {
  const groups = new Map<string, Message[]>();
  for (const m of data) {
    if (classify(m.subject, m.body) !== "subscription") continue;
    for (const key of new Set(
      addresses(m.labels.includes("SENT") ? m.to : m.from),
    ))
      groups.set(key, [...(groups.get(key) || []), m]);
  }
  const archive = useMutation({
    mutationFn: (ids: string[]) =>
      api("/google/modify", { ids, remove: ["INBOX"] }),
    onSuccess: refreshMailbox,
  });
  return (
    <div className="card">
      <p>
        Possible newsletters detected by keyword · based on {data.length}{" "}
        recently cached messages
      </p>
      {archive.error && <p role="alert">{archive.error.message}</p>}
      {!groups.size && <p>No matches found.</p>}
      {[...groups]
        .sort((a, b) => b[1].length - a[1].length)
        .map(([email, items]) => {
          items.sort((a, b) => b.date - a.date);
          const ids = items
            .filter((m) => m.labels.includes("INBOX"))
            .map((m) => m.id);
          return (
            <details key={email} className="mx-entry">
              <summary>
                {email}
                <small className="block font-normal">
                  {items.length} {items.length === 1 ? "message" : "messages"} ·
                  Latest {date(items[0].date)}
                </small>
              </summary>
              {items.map((m) => {
                const sent = m.labels.includes("SENT"),
                  Direction = sent ? ArrowUpRight : ArrowDownLeft;
                return (
                  <a key={m.id} className="mx-subscription" href={link(m.id)}>
                    <small>
                      <Direction aria-hidden="true" size={16} />
                      {sent ? "Sent" : "Received"}
                    </small>
                    <span>{m.subject || "Untitled"}</span>
                  </a>
                );
              })}
              {!!ids.length && (
                <button
                  disabled={archive.isPending}
                  onClick={() => archive.mutate(ids)}
                >
                  <Archive />
                  Archive {ids.length} inbox{" "}
                  {ids.length === 1 ? "message" : "messages"}
                </button>
              )}
            </details>
          );
        })}
    </div>
  );
}
function Outbox() {
  const {
    data = [],
    error,
    isPending,
  } = useData<
    { id: string; due: number; state: string; to: string; subject: string }[]
  >("/outbox");
  const series = useMutation({
    mutationFn: ({ key, action }: { key: string; action: string }) =>
      api("/google/series", { key, action }),
    onSuccess: async () => {
      await refreshPaths("/outbox", "/engine");
    },
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api("/outbox", { id }),
    onSuccess: () => {
      void refreshPaths("/outbox", "/engine");
    },
  });
  return (
    <div className="mx-reader">
      <h2>Outbox</h2>
      {series.error && <p role="alert">{series.error.message}</p>}
      {error || cancel.error ? (
        <p role="alert">{(error || cancel.error)?.message}</p>
      ) : isPending ? (
        <p>Loading…</p>
      ) : (
        !data.length && <p>No pending deliveries.</p>
      )}
      {data.map((j) => (
        <div className="mx-entry" key={j.id}>
          <strong>{j.subject}</strong> {j.to}
          <p>
            {j.state} · {date(j.due)}
          </p>
          {j.id.startsWith("series-") &&
            ["queued", "held"].includes(j.state) && (
              <div>
                {[j.state === "queued" ? "pause" : "resume", "cancel"].map(
                  (action) => (
                    <button
                      key={action}
                      disabled={series.isPending}
                      onClick={() => {
                        if (
                          confirm(
                            action === "resume"
                              ? "Resume future sends and skip missed dates?"
                              : action === "pause"
                                ? "Pause all pending sends in this series?"
                                : "Cancel every pending send in this series?",
                          )
                        )
                          series.mutate({ key: j.id.slice(7, 43), action });
                      }}
                    >
                      {action === "resume"
                        ? "Resume"
                        : action === "pause"
                          ? "Pause"
                          : "Cancel"}{" "}
                      series
                    </button>
                  ),
                )}
              </div>
            )}
          {j.state === "queued" && (
            <button
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(j.id)}
            >
              Cancel delivery
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
function Unsubscribe({ message }: { message: Message }) {
  const request = useMutation({
    mutationFn: () =>
      api("/google/unsubscribe", { id: message.id, to: message.unsubscribe }),
  });
  return (
    <div>
      <button
        disabled={request.isPending || request.isSuccess}
        onClick={() => {
          if (
            confirm(
              "Send an Unsubscribe email to " +
                message.unsubscribe +
                "? This shares your address. Only continue if you trust this sender.",
            )
          )
            request.mutate();
        }}
      >
        Unsubscribe
      </button>
      {request.error && <p role="alert">{request.error.message}</p>}
      {request.data && (
        <p role="status">
          {request.data.state === "sent"
            ? "Request sent. The sender decides when to stop delivery."
            : request.data.state === "queued"
              ? "Request queued. Check Outbox."
              : "Check Gmail Sent and Outbox before trying again."}
        </p>
      )}
    </div>
  );
}
function Inbox({
  owner,
  data,
  compose,
}: {
  owner: string;
  data: Message[];
  compose: (draft: Draft) => void;
}) {
  const labels = useData<{ id: string; name: string }[]>("/google/labels");
  const engine = useData<EngineSnapshot>("/engine");
  const snoozes = useData<Record<string, number>>("/snooze");
  const snooze = useMutation({
    mutationFn: (until: number | null) => api("/snooze", { id, until }),
    onSuccess: async () => {
      await snoozes.refetch();
      select("");
    },
  });
  const custom = labels.data?.filter((l) => l.id.startsWith("Label_")) || [];
  const folderOptions = Object.entries(folders).concat(
    custom.map((label) => [label.id, label.name]),
  );
  const [folder, open] = useState(
    outbox() ? "OUTBOX" : source() ? "ALL" : "INBOX",
  );
  const [previews, preview] = useState<Record<string, string>>({});
  const [id, select] = useState(source);
  const [checked, check] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [shortcuts, setShortcuts] = useState(() => {
    try {
      return localStorage.getItem("mailora.inbox-shortcuts") !== "off";
    } catch {
      return true;
    }
  });
  const [search, results] = useState<Message[]>();
  const [next, page] = useState<string>();
  const [submitted, submit] = useState("");
  const [offset, move] = useState(0);
  const cached = useData<Message[]>(
    offset ? "/google/messages?offset=" + offset : "/google/messages",
  );
  const loaded = search || (offset ? cached.data || [] : data);
  const missing = id && id === source() && !loaded.some((m) => m.id === id);
  const original = useQuery({
    queryKey: ["source", id],
    enabled: !!missing && !cached.isPending,
    queryFn: () => api<Message>("/google/cached/" + encodeURIComponent(id)),
    refetchInterval: false,
  });
  const messages = useMemo(
    () => (missing && original.data ? [original.data, ...loaded] : loaded),
    [missing, original.data, loaded],
  );
  function browse(n: number) {
    cancelSearch();
    move(n);
    check([]);
    select("");
  }
  const habits = useData<{
    enabled: boolean;
    senders: SenderHabit[];
  }>("/priority");
  const learn = useMutation({
    mutationFn: (body: object) => api("/priority", body),
    onSuccess: async () => {
      await habits.refetch();
    },
  });
  const habitsBySender = useMemo(
    () => new Map(habits.data?.senders?.map((h) => [h.sender, h])),
    [habits.data?.senders],
  );
  const habit = (m: Message) =>
    habitsBySender.get(m.from?.trim().toLowerCase());
  const ranked = folder === "INBOX" && !search && habits.data?.enabled;
  // Filter only loaded mail while typing. Gmail handles submitted queries,
  // including advanced operators and messages outside the loaded page.
  const term = !search && folder !== "OUTBOX" ? query.trim().toLowerCase() : "";
  const matches = useMemo(
    () => (term ? messages.filter((m) => matchesTerm(m, term)) : messages),
    [term, messages],
  );
  const filtered = useMemo(() => {
    if (search) return matches;
    const visible = matches.filter((m) =>
      inFolder(m.labels, folder, !!snoozes.data?.[m.id]),
    );
    if (folder !== "INBOX") return visible;
    // Compute each score once per inbox change, never inside the comparator.
    return visible
      .map((message) => ({
        message,
        score: inboxRank(
          signalsFor(message).weight,
          ranked
            ? habitsBySender.get(message.from?.trim().toLowerCase())
            : undefined,
        ),
      }))
      .sort((a, b) => b.score - a.score)
      .map((row) => row.message);
  }, [matches, folder, search, snoozes.data, ranked, habitsBySender]);
  const selected = filtered.find((m) => m.id === id);
  const list = useRef<HTMLDivElement>(null);
  const openedRow = useRef<HTMLButtonElement | null>(null);
  const lastRead = useRef("");
  function read(messageId: string) {
    // Bulk controls and the open conversation must never disagree on targets.
    check([]);
    lastRead.current = messageId;
    if (
      matchMedia("(max-width: 1100px)").matches &&
      !history.state?.mailoraReader &&
      !source()
    ) {
      // Give the system Back gesture a list to return to without putting
      // message identifiers or search terms into browser history.
      history.pushState({ mailoraReader: true }, "", "#Smart%20Inbox?read");
    }
    select(messageId);
  }
  function returnToList() {
    if (history.state?.mailoraReader && lastRead.current) {
      history.back();
      return;
    }
    if (source()) history.replaceState(null, "", "#Smart%20Inbox");
    select("");
  }
  const bulk = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const selectedId = selected?.id;
  useEffect(() => {
    if (selectedId) {
      openedRow.current =
        list.current?.querySelector<HTMLButtonElement>(
          '.mx-item button[aria-current="true"]',
        ) ?? null;
      if (matchMedia("(max-width: 1100px)").matches) {
        back.current?.focus({ preventScroll: true });
        back.current?.scrollIntoView({ block: "start" });
      }
    } else if (openedRow.current) {
      if (history.state?.mailoraReader)
        history.replaceState(null, "", "#Smart%20Inbox");
      const row = openedRow.current;
      openedRow.current = null;
      if (row.isConnected && matchMedia("(max-width: 1100px)").matches) {
        row.focus({ preventScroll: true });
        row.scrollIntoView({ block: "center" });
      }
    }
  }, [selectedId]);
  const thread = useMemo(
    () =>
      selected
        ? messages
            .filter(
              (m) =>
                m.id === selected.id ||
                (m.threadId && m.threadId === selected.threadId),
            )
            .sort((a, b) => a.date - b.date)
        : [],
    [selected, messages],
  );
  useEffect(() => preview({}), [selected?.threadId]);
  const pendingSearch = useRef<AbortController | null>(null);
  useEffect(() => () => pendingSearch.current?.abort(), []);
  const find = useMutation({
    mutationFn: ({
      token,
      q,
      signal,
    }: {
      token: string;
      q: string;
      signal: AbortSignal;
    }) =>
      api<{ messages: Message[]; nextPageToken?: string }>(
        "/google/search?" + new URLSearchParams({ q, page: token }),
        undefined,
        signal,
      ),
    onSuccess: (r, { token, q, signal }) => {
      if (signal.aborted) return;
      results((previous) => {
        const byId = new Map(
          (token ? previous || [] : []).map((m) => [m.id, m]),
        );
        for (const message of r.messages) byId.set(message.id, message);
        return [...byId.values()];
      });
      page(r.nextPageToken);
      select("");
      check([]);
      open("ALL");
      if (!token) submit(q);
      if (q === "in:inbox" && r.messages.length)
        void refreshPaths("/google/messages");
    },
  });
  function searchGmail(token: string, term = query) {
    pendingSearch.current?.abort();
    pendingSearch.current = new AbortController();
    find.mutate({
      token,
      q: token ? submitted : term,
      signal: pendingSearch.current.signal,
    });
  }
  function cancelSearch() {
    pendingSearch.current?.abort();
    pendingSearch.current = null;
    find.reset();
  }
  function chooseFolder(key: string) {
    if (outbox()) history.replaceState(null, "", "#Smart%20Inbox");
    navigate(key);
  }
  function navigate(f: string) {
    cancelSearch();
    move(0);
    open(f);
    select("");
    check([]);
    results(undefined);
    page(undefined);
    setQuery("");
  }
  const action = useMutation({
    mutationFn: ([path, body]: [string, object]) =>
      api("/google/" + path, body),
    onError: async (_, [path]) => {
      if (path === "sync") await refreshPaths("/google/status");
    },
    onSuccess: async (_, [path]) => {
      check([]);
      if (path === "labels") {
        await labels.refetch();
        return;
      }
      if (search) navigate("ALL");
      if (path === "modify") await refreshMailbox();
      else
        await refreshPaths(
          "/google/messages",
          "/google/status",
          "/engine",
          "/away",
          "/snooze",
          "/priority",
          "/outbox",
        );
    },
  });
  function modify(change: object) {
    const ids = selected
      ? [selected.id]
      : filtered.filter((m) => checked.includes(m.id)).map((m) => m.id);
    if (ids.length) action.mutate(["modify", { ids, ...change }]);
  }
  function reply(m: Message, all = false, body = "") {
    const recipients = addresses(m.labels.includes("SENT") ? m.to : m.from);
    compose({
      ...empty,
      to: recipients.join(", "),
      cc: all
        ? addresses(m.to + ", " + m.cc)
            .filter(
              (a) =>
                a.toLowerCase() !== owner.toLowerCase() &&
                !recipients.includes(a),
            )
            .join(", ")
        : "",
      body,
      subject: m.subject.replace(/^(?!Re:)/i, "Re: "),
      threadId: m.threadId,
      context: thread,
      sourceBody: m.body,
      sourceId: m.id,
    });
  }
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.isComposing ||
        e.shiftKey ||
        document.querySelector("dialog[open]") ||
        (e.target as HTMLElement)?.isContentEditable ||
        (e.target as Element)?.matches("input,textarea,select")
      )
        return;
      if (e.key === "Escape") {
        if (selected) returnToList();
        else check([]);
        return;
      }
      if (!shortcuts || e.repeat) return;
      if (e.key === "c") compose(empty);
      if (e.key === "r" && selected) reply(selected);
      if (e.key === "j" || e.key === "k") {
        const next =
          filtered[
            filtered.findIndex((m) => m.id === id) + (e.key === "j" ? 1 : -1)
          ];
        if (next) read(next.id);
      }
    }
    function hash() {
      if (outbox()) navigate("OUTBOX");
      else if (source()) {
        navigate("ALL");
        select(source());
      } else if (history.state?.mailoraReader && lastRead.current) {
        check([]);
        select(lastRead.current);
      } else if (location.hash === "#Smart%20Inbox") {
        if (folder === "OUTBOX") navigate("INBOX");
        else select("");
      }
    }
    addEventListener("keydown", keyboard);
    addEventListener("hashchange", hash);
    return () => {
      removeEventListener("keydown", keyboard);
      removeEventListener("hashchange", hash);
    };
  });
  const issue =
    snooze.error || snoozes.error || action.error || find.error || labels.error;
  return (
    <>
      <div className="mx-row mx-toolbar">
        <button className="btn primary" onClick={() => compose(empty)}>
          <Plus />
          Compose
        </button>
        <form
          className="mx-row mx-search"
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) searchGmail("");
          }}
        >
          <input
            type="search"
            value={query}
            maxLength={500}
            placeholder="Search Gmail"
            title="Search Gmail with from: or has:attachment"
            aria-label="Search Gmail"
            disabled={find.isPending}
            onChange={(e) => {
              setQuery(e.target.value);
              check([]);
              select("");
              results(undefined);
              page(undefined);
            }}
          />
          <button
            aria-label="Search"
            title="Search all Gmail"
            disabled={find.isPending || !query.trim()}
          >
            <Search />
          </button>
        </form>
        <button
          disabled={action.isPending}
          onClick={() => action.mutate(["sync", {}])}
        >
          <RefreshCw />
          Sync
        </button>
      </div>
      <div className="mx-options">
        <Offline mail={data} />
        <details className="mx-shortcuts">
          <summary>Keyboard shortcuts</summary>
          <label>
            <input
              type="checkbox"
              checked={shortcuts}
              onChange={(event) => {
                const enabled = event.target.checked;
                setShortcuts(enabled);
                try {
                  localStorage.setItem(
                    "mailora.inbox-shortcuts",
                    enabled ? "on" : "off",
                  );
                } catch {
                  // The current session still honors the user's choice.
                }
              }}
            />
            Enable single-key inbox shortcuts
          </label>
          <p>
            J / K: next or previous message · C: compose · R: reply · Esc:
            return to list
          </p>
        </details>
      </div>
      {issue && (
        <p role="alert">
          {issue.message}{" "}
          {/permission|authorization|reconnect|connect (google|gmail)/i.test(
            issue.message,
          ) && <a href="#Integrations">Check Gmail access</a>}
        </p>
      )}
      {(action.isPending || find.isPending) && (
        <p role="status">Updating Gmail…</p>
      )}
      <div className={"mx-shell " + (selected ? "mx-reading" : "")}>
        <div className="mx-folders" role="group" aria-label="Mail folders">
          <small>{owner}</small>
          <select
            aria-label="Mail folder"
            value={search ? "" : folder}
            onChange={(event) => chooseFolder(event.target.value)}
          >
            {search && (
              <option value="" disabled>
                Gmail results
              </option>
            )}
            {folderOptions.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
          {folderOptions.map(([key, name]) => (
            <button
              aria-current={!search && folder === key}
              key={key}
              onClick={() => chooseFolder(key)}
            >
              {name}
            </button>
          ))}
          <button
            onClick={() => {
              const name = prompt("Label name");
              if (name) action.mutate(["labels", { name }]);
            }}
          >
            <Tag />
            New label
          </button>
        </div>
        {folder === "OUTBOX" ? (
          <Outbox />
        ) : (
          <>
            <div className="mx-list" ref={list}>
              {checked.length > 0 && (
                <button
                  className="btn mx-jump"
                  onClick={() => {
                    bulk.current?.focus({ preventScroll: true });
                    bulk.current?.scrollIntoView({ block: "start" });
                  }}
                >
                  Actions for {checked.length} selected
                </button>
              )}
              <small className="mx-count">
                {term
                  ? "On this page · Enter searches all Gmail"
                  : search
                    ? "Gmail results"
                    : offset
                      ? "Older mail"
                      : "Recent mail"}{" "}
                · {filtered.length}
              </small>
              {folder === "INBOX" && !search && (
                <details>
                  <summary>Sender priority · {ranked ? "On" : "Off"}</summary>
                  <p>
                    Learn from opens and your corrections. Open a message to
                    change its sender priority. Urgent signals still come first.
                    Store up to 20 message IDs per sender for 40 senders in your
                    encrypted workspace.
                  </p>
                  <button
                    disabled={learn.isPending}
                    onClick={() =>
                      learn.mutate({ action: ranked ? "disable" : "enable" })
                    }
                  >
                    {ranked ? "Turn off and clear" : "Enable sender priority"}
                  </button>
                  {ranked && (
                    <button
                      disabled={learn.isPending}
                      onClick={() => learn.mutate({ action: "reset" })}
                    >
                      Reset ranking
                    </button>
                  )}
                  {learn.error && <p role="alert">{learn.error.message}</p>}
                </details>
              )}
              {!search && offset > 0 && (
                <button onClick={() => browse(offset - 150)}>Newer mail</button>
              )}
              {cached.error && !search && (
                <div role="alert">
                  {cached.error.message}
                  <button
                    disabled={cached.isFetching}
                    onClick={() => void cached.refetch()}
                  >
                    Retry loading mail
                  </button>
                </div>
              )}
              {cached.isPending && !search ? (
                <p role="status">Loading mail…</p>
              ) : (
                !filtered.length &&
                !find.isPending &&
                (!cached.error || search) &&
                (search ? (
                  <p>No messages matched your Gmail search.</p>
                ) : term ? (
                  <p>No matches on this page. Press Enter to search Gmail.</p>
                ) : folder === "INBOX" && !offset ? (
                  <div>
                    <p>
                      No inbox messages in the recent mail saved by Mailora.
                    </p>
                    <button
                      className="btn"
                      disabled={find.isPending || action.isPending}
                      onClick={() => {
                        setQuery("in:inbox");
                        searchGmail("", "in:inbox");
                      }}
                    >
                      Search Gmail inbox
                    </button>
                  </div>
                ) : (
                  <p>No messages here. Search Gmail for older mail.</p>
                ))
              )}
              {filtered.map((m) => (
                <MessageRow
                  key={m.id}
                  message={m}
                  current={id === m.id}
                  checked={checked.includes(m.id)}
                  inbox={folder === "INBOX"}
                  habit={ranked ? habit(m) : undefined}
                  onCheck={(enabled) => {
                    select("");
                    check((ids) =>
                      enabled ? [...ids, m.id] : ids.filter((v) => v !== m.id),
                    );
                  }}
                  onOpen={() => {
                    read(m.id);
                    if (ranked) learn.mutate({ action: "open", id: m.id });
                  }}
                />
              ))}
              {!search && loaded.length === 150 && (
                <button onClick={() => browse(offset + 150)}>Older mail</button>
              )}
              {next && (
                <button
                  disabled={find.isPending}
                  onClick={() => searchGmail(next)}
                >
                  Load more
                </button>
              )}
            </div>
            <div
              className="mx-reader"
              key={JSON.stringify([
                sessionStorage.getItem("currentWorkspace"),
                id,
              ])}
            >
              {selected && (
                <button ref={back} onClick={returnToList}>
                  <ArrowLeft />
                  Back to list
                </button>
              )}
              {missing && original.isPending ? (
                <p role="status">Loading message…</p>
              ) : missing && original.error ? (
                <div role="alert">
                  {original.error.message}
                  <button
                    disabled={original.isFetching}
                    onClick={() => void original.refetch()}
                  >
                    Retry loading message
                  </button>
                </div>
              ) : (
                !checked.length &&
                !selected && (
                  <p className="mx-empty">
                    {id ? "Message unavailable." : "Select a message to read."}
                    {!id &&
                      shortcuts &&
                      " Use J / K to navigate and C to compose."}
                  </p>
                )
              )}
              {checked.length > 0 && (
                <button ref={bulk} onClick={() => check([])}>
                  Clear {checked.length} selected
                </button>
              )}
              {(checked.length > 0 || selected) && (
                <fieldset disabled={action.isPending} className="mx-row">
                  {!checked.length &&
                    selected &&
                    (snoozes.data?.[id] ? (
                      <button
                        disabled={snooze.isPending}
                        onClick={() => snooze.mutate(null)}
                      >
                        Unsnooze · {date(snoozes.data[id])}
                      </button>
                    ) : (
                      selected.labels.includes("INBOX") && (
                        <select
                          aria-label="Snooze in Mailora"
                          value=""
                          disabled={snooze.isPending}
                          onChange={(e) =>
                            snooze.mutate(
                              Date.now() + Number(e.target.value) * 3600000,
                            )
                          }
                        >
                          <option value="" disabled>
                            Snooze in Mailora
                          </option>
                          <option value="1">1 hour</option>
                          <option value="24">1 day</option>
                          <option value="168">1 week</option>
                        </select>
                      )
                    ))}
                  <button onClick={() => modify({ remove: ["INBOX"] })}>
                    <Archive />
                    Archive
                  </button>
                  <button onClick={() => modify({ add: ["INBOX"] })}>
                    Move to inbox
                  </button>
                  {["STARRED", "UNREAD", "IMPORTANT"].map((label) => {
                    const remove = checked.length
                      ? filtered
                          .filter((m) => checked.includes(m.id))
                          .every((m) => m.labels.includes(label))
                      : selected?.labels.includes(label);
                    return (
                      <button
                        key={label}
                        onClick={() =>
                          modify({ [remove ? "remove" : "add"]: [label] })
                        }
                      >
                        {label === "STARRED" ? (
                          <Star />
                        ) : label === "UNREAD" ? (
                          <MailOpen />
                        ) : null}
                        {label === "UNREAD"
                          ? remove
                            ? "Mark as read"
                            : "Mark as unread"
                          : label === "STARRED"
                            ? remove
                              ? "Remove star"
                              : "Star"
                            : remove
                              ? "Remove importance"
                              : "Mark important"}
                      </button>
                    );
                  })}
                  {checked.length > 10 && (
                    <small role="status">
                      Select up to 10 messages to move to Trash or restore.
                    </small>
                  )}
                  <button
                    disabled={checked.length > 10}
                    onClick={() => {
                      if (
                        folder === "TRASH" ||
                        confirm("Move selected messages to trash?")
                      )
                        modify({ trash: folder !== "TRASH" });
                    }}
                  >
                    <Trash2 />
                    {folder === "TRASH" ? "Restore" : "Trash"}
                  </button>
                  {custom.length > 0 && (
                    <select
                      value=""
                      aria-label="Apply label"
                      onChange={(e) => modify({ add: [e.target.value] })}
                    >
                      <option value="" disabled>
                        Apply label
                      </option>
                      {custom.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  )}
                </fieldset>
              )}
              {thread.length > 1 && (
                <small>{thread.length} messages loaded · Oldest first</small>
              )}
              {thread.map((m) => (
                <details
                  id={"original-" + m.id}
                  key={m.id}
                  className="mx-entry"
                  open={m.id === id}
                >
                  <summary>
                    {m.subject || "Untitled"}
                    {thread.length > 1 && (
                      <small className="mx-context">
                        {m.from} · {date(m.date)}
                      </small>
                    )}
                  </summary>
                  <p className="mx-address">
                    <strong>{m.from}</strong> → {m.to}
                    {m.cc && <span> · Cc {m.cc}</span>}
                  </p>
                  <small>
                    {date(m.date)} · {classify(m.subject, m.body)}
                  </small>
                  {signalsFor(m).reasons.length > 0 && (
                    <p>Inbox signals · {signalsFor(m).reasons.join(" · ")}</p>
                  )}
                  {ranked && m.id === id && m.labels.includes("INBOX") && (
                    <label>
                      Sender priority{" "}
                      <select
                        disabled={learn.isPending}
                        value={habit(m)?.preference || "auto"}
                        onChange={(e) =>
                          learn.mutate({
                            action: "correct",
                            id: m.id,
                            preference: e.target.value,
                          })
                        }
                      >
                        <option value="auto">Learn from opens</option>
                        <option value="higher">Higher priority</option>
                        <option value="lower">Lower priority</option>
                      </select>
                    </label>
                  )}
                  {m.unsubscribe && <Unsubscribe message={m} />}
                  <MailBody
                    body={m.body}
                    message={m.id}
                    hasLayout={m.hasLayout}
                  />
                  <div className="mx-row">
                    <button onClick={() => reply(m)}>
                      <Reply />
                      Reply
                    </button>
                    <button onClick={() => reply(m, true)}>
                      <ReplyAll />
                      Reply all
                    </button>
                    <button
                      onClick={() =>
                        compose({
                          ...empty,
                          subject: "Fwd: " + m.subject,
                          body: "\n\nFrom: " + m.from + "\n" + m.body,
                        })
                      }
                    >
                      <Forward />
                      Forward text
                    </button>
                  </div>
                  <MessageHelp
                    current={m}
                    thread={thread}
                    previews={previews}
                    sender={m.labels.includes("SENT") ? m.to : m.from}
                    key={m.id + "-" + m.date}
                    body={m.body}
                    subject={m.subject}
                    draft={(text) => reply(m, false, text)}
                  />
                  {m.attachments.map((a) => (
                    <Attachment
                      key={m.id + "-" + a.id}
                      message={m.id}
                      file={a}
                      onPreview={(value) =>
                        preview((old) => ({
                          ...old,
                          [m.id + ":" + a.id]: value,
                        }))
                      }
                    />
                  ))}
                  {engine.data?.items
                    .filter((i) => i.source === m.id)
                    .map((i) => (
                      <p key={i.id}>
                        {i.kind} · {i.title} · {i.state}
                      </p>
                    ))}
                </details>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}

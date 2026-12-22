import MailLibrary from "./MailLibrary";
import { possibleDuplicates } from "../api/mailFormatting";
import { MailBody } from "./MailBody";
import MailBrief from "./MailBrief";
import { planChange, type MailAction, type LabelChange } from "./MailActions";
import AttachmentView, { type Attachment } from "./MailAttachment";
import { z } from "zod";
import { useState, useEffect } from "react";
import {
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
  Send,
} from "lucide-react";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { api, useData, refresh, refreshLabels } from "./shared";
import { Calendar } from "./MailCalendar";
import { Compose, empty, type Contact, type Draft } from "./MailCompose";
import { addresses } from "./MailUtils";
import { classify, type EngineSnapshot } from "../api/enginePolicy";

type Message = {
  id: string;
  threadId: string;
  messageId?: string;
  date: number;
  labels: string[];
  subject: string;
  from: string;
  to: string;
  cc: string;
  bcc?: string;
  replyTo?: string;
  body: string;
  attachments: Attachment[];
};
const folders = {
  INBOX: "Inbox",
  ATTACHMENTS: "Attachments",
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
  const status = useData<{ email?: string; scopes: string[] }>(
    "/google/status",
  );
  const scope =
    page === "Calendar"
      ? "calendar"
      : page === "Contacts"
        ? "contacts"
        : "gmail";
  if (status.isPending) return <p>Checking Google access…</p>;
  if (!status.data?.scopes.includes(scope))
    return (
      <section className="card mx">
        {status.error?.message || "Google access required for " + scope + "."}{" "}
        <a href="#Integrations">Manage connections →</a>
      </section>
    );
  if (page === "Calendar") return <Calendar />;
  return (
    <Mailbox
      key={page}
      page={page}
      owner={status.data.email!}
      contacts={status.data.scopes.includes("contacts")}
    />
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
  useEffect(() => {
    function handoff() {
      const recipient = new URLSearchParams(location.hash.split("?")[1]).get(
        "unsubscribe",
      );
      if (page !== "Smart Inbox" || !recipient) return;
      history.replaceState(null, "", "#Smart%20Inbox");
      if (!z.email().safeParse(recipient).success) {
        notify("Invalid unsubscribe address.");
        return;
      }
      compose(
        (current) =>
          current ?? {
            ...empty,
            to: recipient,
            subject: "Unsubscribe",
            body: "Please unsubscribe this email address from your mailing list.",
          },
      );
    }
    handoff();
    addEventListener("hashchange", handoff);
    return () => removeEventListener("hashchange", handoff);
  }, [page]);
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
      {error && <p role="alert">{error.message}</p>}
      {isPending && <p>Loading messages…</p>}
      {page === "Contacts" ? (
        <People write={(to) => compose({ ...empty, to })} />
      ) : page === "Smart Inbox" ? (
        <Inbox owner={owner} data={data} compose={compose} />
      ) : (
        <Groups data={data} subscriptions={page === "Subscription Manager"} />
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
function People({ write }: { write: (to: string) => void }) {
  const {
    data = [],
    error,
    isPending,
  } = useData<Contact[]>("/google/contacts");
  const [q, query] = useState("");
  const filtered = data.filter((c) =>
    (c.name + " " + c.email).toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <div className="card">
      <input
        type="search"
        placeholder="Find contacts"
        aria-label="Find contacts"
        onChange={(e) => query(e.target.value)}
      />
      {error ? (
        <p role="alert">{error.message}</p>
      ) : isPending ? (
        <p>Fetching Google contacts…</p>
      ) : (
        !filtered.length && <p>No matching contacts.</p>
      )}
      {filtered.map((c) => (
        <div key={c.email} className="mx-row mx-entry">
          <strong>{c.name}</strong>
          {c.email}
          <button onClick={() => write(c.email)}>
            <Send />
            Write
          </button>
        </div>
      ))}
    </div>
  );
}
function Groups({
  data,
  subscriptions,
}: {
  data: Message[];
  subscriptions: boolean;
}) {
  const groups = new Map<string, Message[]>();
  for (const m of data) {
    if (subscriptions && classify(m.subject, m.body) !== "subscription")
      continue;
    for (const key of addresses(m.labels.includes("SENT") ? m.to : m.from))
      groups.set(key, [...(groups.get(key) || []), m]);
  }
  const archive = useMutation({
    mutationFn: (ids: string[]) =>
      api("/google/modify", { ids, remove: ["INBOX"] }),
    onSuccess: () => {
      void refresh();
    },
  });
  return (
    <div className="card">
      <p>
        {subscriptions
          ? "Possible newsletters detected by keyword"
          : "Your mailbox → correspondents"}{" "}
        · based on {data.length} recently cached messages
      </p>
      {archive.error && <p role="alert">{archive.error.message}</p>}
      {!groups.size && <p>No matches found.</p>}
      {[...groups]
        .sort((a, b) => b[1].length - a[1].length)
        .map(([email, items]) => {
          const ids = items
            .filter((m) => m.labels.includes("INBOX"))
            .map((m) => m.id);
          return (
            <details key={email} className="mx-entry">
              <summary>
                {email} · {items.length} messages · latest {date(items[0].date)}
              </summary>
              {items.map((m) => (
                <p key={m.id}>
                  {m.labels.includes("SENT") ? "↗ Sent" : "↙ Received"} ·{" "}
                  <a href={"#Smart%20Inbox?message=" + m.id}>
                    {m.subject || "Untitled"}
                  </a>
                </p>
              ))}
              {subscriptions && !!ids.length && (
                <button
                  disabled={archive.isPending}
                  onClick={() => archive.mutate(ids)}
                >
                  <Archive />
                  Archive {ids.length} inbox messages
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
  const cancel = useMutation({
    mutationFn: (id: string) => api("/outbox", { id }),
    onSuccess: () => {
      void refresh();
    },
  });
  return (
    <div className="mx-reader">
      <h2>Outbox</h2>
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
  const pins = useQuery({
    queryKey: ["/google/pins", owner],
    queryFn: () => api<string[]>("/google/pins"),
    refetchInterval: false,
  });
  const pinned = new Set(pins.data);
  const pin = useMutation({
    mutationFn: (id: string) =>
      api("/google/pins", { id, pinned: !pinned.has(id) }),
    onSuccess: async () => {
      await pins.refetch();
    },
  });
  const snoozes = useData<Record<string, number>>("/snooze");
  const snooze = useMutation({
    mutationFn: (until: number | null) => api("/snooze", { id, until }),
    onSuccess: async () => {
      await snoozes.refetch();
      select("");
    },
  });
  const custom = labels.data?.filter((l) => l.id.startsWith("Label_")) || [];
  const [folder, open] = useState(
    outbox() ? "OUTBOX" : source() ? "ALL" : "INBOX",
  );
  const [id, select] = useState(source);
  const [checked, check] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [search, results] = useState<Message[]>();
  const [next, page] = useState<string>();
  const [submitted, submit] = useState("");
  const [older, expand] = useState(false);
  const cache = useInfiniteQuery({
    queryKey: ["/google/cache"],
    initialPageParam: 3,
    enabled: older,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    queryFn: ({ pageParam }) =>
      api<{ messages: Message[]; more: boolean }>(
        "/google/cache?page=" + pageParam,
      ),
    getNextPageParam: (last, _, num) => (last.more ? num + 1 : undefined),
  });
  const [filter, applyFilter] = useState("");
  const linked = useQuery({
    queryKey: ["/google/cached", id],
    enabled:
      !!id &&
      id === source() &&
      folder === "ALL" &&
      !data.some((m) => m.id === id),
    refetchInterval: false,
    queryFn: () => api<Message>("/google/cached/" + encodeURIComponent(id)),
  });
  const messages =
    search ||
    Array.from(
      new Map(
        [
          ...(linked.data ? [linked.data] : []),
          ...(cache.data?.pages.flatMap((p) => p.messages) || []),
          ...data,
        ].map((m) => [m.id, m]),
      ).values(),
    ).sort((a, b) => b.date - a.date);
  const duplicates = possibleDuplicates(messages);
  const filteredBy = (m: Message) =>
    !filter ||
    (filter === "pinned" && pinned.has(m.id)) ||
    (filter === "possible duplicates" && duplicates.has(m.id)) ||
    (filter === "attachments"
      ? m.attachments.length > 0
      : filter === "unread"
        ? m.labels.includes("UNREAD")
        : classify(m.subject, m.body) === filter);

  const filtered = messages.filter(
    (m) =>
      filteredBy(m) &&
      (!!search ||
        folder === "ALL" ||
        (folder === "SNOOZED"
          ? !!snoozes.data?.[m.id]
          : folder === "INBOX"
            ? m.labels.includes(folder) && !snoozes.data?.[m.id]
            : folder === "ARCHIVE"
              ? !m.labels.some((v) =>
                  ["INBOX", "SPAM", "TRASH", "SENT", "DRAFT"].includes(v),
                )
              : m.labels.includes(folder))),
  );
  if (!search && pinned.size)
    filtered.sort(
      (a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)),
    );
  const selected = filtered.find((m) => m.id === id);
  const conversation = useQuery({
    queryKey: ["/google/thread", selected?.threadId],
    enabled: !!selected?.threadId,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    staleTime: 60000,
    queryFn: () =>
      api<Message[]>(
        "/google/thread/" + encodeURIComponent(selected!.threadId),
      ),
  });
  const thread = selected
    ? conversation.data?.length
      ? conversation.data
      : messages
          .filter((m) => m.threadId === selected.threadId)
          .sort((a, b) => a.date - b.date)
    : [];
  const [threadLimit, showThread] = useState(10);
  useEffect(() => {
    showThread(10);
  }, [id]);
  const visible = thread.filter(
    (m, i) => m.id === id || i >= thread.length - threadLimit,
  );
  const find = useMutation({
    mutationFn: (token: string) =>
      api<{ messages: Message[]; nextPageToken?: string }>(
        "/google/search?" +
          new URLSearchParams({ q: token ? submitted : query, page: token }),
      ),
    onSuccess: (r, token) => {
      results([
        ...new Map(
          [...(token ? search || [] : []), ...r.messages].map((m) => [m.id, m]),
        ).values(),
      ]);
      page(r.nextPageToken);
      select("");
      check([]);
      open("ALL");
      applyFilter("");
      if (!token) submit(query);
    },
  });
  function navigate(f: string) {
    open(f);
    applyFilter("");
    select("");
    check([]);
    results(undefined);
    page(undefined);
    setQuery("");
  }
  const action = useMutation({
    mutationFn: ([path, body]: [string, object]) =>
      api("/google/" + path, body),
    onSuccess: async () => {
      check([]);
      if (search) navigate("ALL");
      await refresh();
    },
  });
  const [undo, remember] = useState<MailAction>();
  const [outcome, report] = useState("");
  const update = useMutation({
    mutationFn: async ({
      forward,
    }: {
      forward: MailAction;
      inverse?: MailAction;
    }) => api("/google/modify", forward),
    onMutate: () => {
      report("");
      remember(undefined);
    },
    onSuccess: async (_result, { forward, inverse }) => {
      remember(inverse);
      report(
        (inverse ? "Updated " : "Reversed changes to ") +
          forward.ids.length +
          " message(s).",
      );
      check([]);
      select("");
      if (search) navigate("ALL");
      await refreshLabels();
    },
    onError: () => {
      report(
        "Some messages may have changed. Sync and verify in Gmail before retrying.",
      );
      void refresh();
    },
  });
  function modify(change: LabelChange) {
    try {
      const ids = checked.length ? checked : [id];
      const rows = filtered.filter((m) => ids.includes(m.id));
      if (ids.length !== rows.length)
        throw Error("Selection changed. Clear it and try again.");
      update.mutate(planChange(rows, change));
    } catch (e) {
      report((e as Error).message);
    }
  }
  const prepare = useMutation({
    mutationFn: async ({
      m,
      edit,
    }: {
      m: Message;
      edit: boolean;
    }): Promise<Draft> => {
      if (
        m.attachments.length > 3 ||
        m.attachments.reduce((n, a) => n + a.size, 0) > 720000 ||
        m.attachments.some((a) => !/^[a-zA-Z0-9 _.-]{1,100}$/.test(a.name))
      )
        throw Error(
          "These files exceed composer limits. Download the attachments and prepare a new message.",
        );
      let originalDraft: string | undefined;
      if (edit) {
        if (m.body.length >= 50000 || m.subject.length > 180)
          throw Error("Long drafts cannot safely be replaced here.");
        let token = "";
        for (let page = 0; page < 10; page++) {
          const result = await api<{
            drafts: { id: string; message: { id: string } }[];
            nextPageToken?: string;
          }>("/google/drafts?page=" + encodeURIComponent(token));
          originalDraft = result.drafts.find((d) => d.message.id === m.id)?.id;
          if (originalDraft || !result.nextPageToken) break;
          token = result.nextPageToken;
        }
        if (!originalDraft)
          throw Error(
            "Draft changed or unavailable in the first 500 results. Sync and try again.",
          );
      }
      const files = await Promise.all(
        m.attachments.map(async (a) => {
          const response = await fetch(
            "/api/google/attachment/" +
              encodeURIComponent(m.id) +
              "/" +
              encodeURIComponent(a.id),
            { redirect: "error" },
          );
          if (
            !response.ok ||
            response.headers.get("Content-Type") !== "application/octet-stream"
          )
            throw Error("Unable to load attachments.");
          const blob = await response.blob();
          if (blob.size !== a.size) throw Error("Attachment length changed.");
          return new File([blob], a.name);
        }),
      );
      return edit
        ? {
            to: addresses(m.to).join(", "),
            cc: addresses(m.cc).join(", "),
            bcc: addresses(m.bcc || "").join(", "),
            body: m.body,
            subject: m.subject,
            files,
            originalDraft,
            threadId: m.threadId,
          }
        : {
            ...empty,
            subject: "Fwd: " + m.subject,
            body: "\n\nFrom: " + m.from + "\n" + m.body,
            files,
          };
    },
    onSuccess: (d) => compose(d),
  });
  function reply(m: Message, all = false, body = "") {
    const recipients = addresses(m.labels.includes("SENT") ? m.to : m.from);
    compose({
      ...empty,
      body,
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
      subject: m.subject.replace(/^(?!Re:)/i, "Re: "),
      threadId: m.threadId,
    });
  }
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.querySelector("dialog[open]") ||
        (e.target as Element)?.matches("input,textarea,select")
      )
        return;
      if (e.key === "c") compose(empty);
      if (e.key === "Escape") select("");
      if (e.key === "r" && selected) reply(selected);
      if (e.key === "j" || e.key === "k")
        select(
          filtered[
            filtered.findIndex((m) => m.id === id) + (e.key === "j" ? 1 : -1)
          ]?.id || "",
        );
    }
    function hash() {
      if (outbox()) navigate("OUTBOX");
      else if (source()) {
        navigate("ALL");
        select(source());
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
    prepare.error ||
    linked.error ||
    cache.error ||
    snooze.error ||
    snoozes.error ||
    pins.error ||
    pin.error ||
    update.error ||
    action.error ||
    find.error ||
    labels.error;
  return (
    <>
      <div className="mx-row">
        <button className="btn primary" onClick={() => compose(empty)}>
          <Plus />
          Compose
        </button>
        <form
          className="mx-row mx-search"
          onSubmit={(e) => {
            e.preventDefault();
            find.mutate("");
          }}
        >
          <input
            type="search"
            maxLength={500}
            disabled={find.isPending}
            value={query}
            placeholder="Search Gmail · from:, has:attachment…"
            aria-label="Search Gmail"
            onChange={(e) => setQuery(e.target.value)}
          />
          <button aria-label="Search" disabled={find.isPending}>
            <Search />
          </button>
        </form>
        <select
          value={filter}
          aria-label="Filter loaded messages"
          onChange={(e) => {
            applyFilter(e.target.value);
            select("");
            check([]);
          }}
        >
          <option value="">All loaded</option>
          {[
            "pinned",
            "possible duplicates",
            "unread",
            "attachments",
            "task",
            "opportunity",
            "subscription",
            "commitment",
            "sensitive",
          ].map((f) => (
            <option value={f} key={f}>
              {f}
            </option>
          ))}
        </select>
        <button
          disabled={action.isPending}
          onClick={() => action.mutate(["sync", {}])}
        >
          <RefreshCw />
          Sync
        </button>
      </div>
      {issue && <p role="alert">{issue.message}</p>}
      {outcome && (
        <div className="mx-row">
          <p role="status">{outcome}</p>
          {undo && (
            <button
              className="btn"
              disabled={update.isPending}
              onClick={() => update.mutate({ forward: undo })}
            >
              Undo last change
            </button>
          )}
        </div>
      )}
      {(action.isPending || update.isPending || find.isPending) && (
        <p role="status">Updating Gmail…</p>
      )}
      <div className={"mx-shell " + (selected ? "mx-reading" : "")}>
        <div className="mx-folders">
          <small>{owner}</small>
          {Object.entries(folders)
            .concat(custom.map((l) => [l.id, l.name]))
            .map(([key, name]) => (
              <button
                aria-current={!search && folder === key}
                key={key}
                onClick={() => {
                  if (outbox())
                    history.replaceState(null, "", "#Smart%20Inbox");
                  navigate(key);
                }}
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
        {folder === "ATTACHMENTS" ? (
          <MailLibrary
            messages={messages}
            read={(key) => {
              navigate("ALL");
              select(key);
            }}
          />
        ) : folder === "OUTBOX" ? (
          <Outbox />
        ) : (
          <>
            <div
              className="mx-list"
              onScroll={(e) => {
                const target = e.currentTarget;
                if (
                  target.scrollHeight - target.clientHeight - target.scrollTop <
                    80 &&
                  !search &&
                  cache.hasNextPage &&
                  !cache.isFetching
                )
                  void cache.fetchNextPage();
              }}
            >
              <small>
                {search ? "Search results" : "Cached mail"} · {filtered.length}
              </small>
              {!filtered.length && (
                <p>No messages here. Search Gmail for older mail.</p>
              )}
              {filtered.length > 0 && (
                <button
                  onClick={() =>
                    check(
                      checked.length
                        ? []
                        : filtered.slice(0, 10).map((m) => m.id),
                    )
                  }
                >
                  {checked.length
                    ? "Clear selection"
                    : "Select first " + Math.min(10, filtered.length)}
                </button>
              )}
              {filtered.map((m) => (
                <div key={m.id} className="mx-item">
                  <input
                    type="checkbox"
                    aria-label={"Select " + m.subject}
                    disabled={
                      update.isPending ||
                      (!checked.includes(m.id) && checked.length >= 10)
                    }
                    checked={checked.includes(m.id)}
                    onChange={(e) =>
                      check(
                        e.target.checked
                          ? [...checked, m.id]
                          : checked.filter((v) => v !== m.id),
                      )
                    }
                  />
                  <button
                    aria-current={id === m.id}
                    onClick={() => select(m.id)}
                  >
                    <small>
                      {new Date(m.date).toLocaleDateString()} ·{" "}
                      {pinned.has(m.id) ? "Pinned · " : ""}
                      {duplicates.has(m.id) ? "Possible duplicate · " : ""}
                      {m.labels.includes("STARRED") ? "★ " : ""}
                      {m.from}
                    </small>
                    {m.labels.includes("UNREAD") ? (
                      <strong>{m.subject || "Untitled"}</strong>
                    ) : (
                      m.subject || "Untitled"
                    )}
                    <small>{m.body.slice(0, 240)}</small>
                  </button>
                </div>
              ))}
              {!search &&
                data.length >= 150 &&
                (!older || cache.hasNextPage || cache.isFetching) && (
                  <button
                    disabled={cache.isFetching}
                    onClick={() =>
                      older ? void cache.fetchNextPage() : expand(true)
                    }
                  >
                    {cache.isFetching ? "Loading…" : "Load older cached mail"}
                  </button>
                )}
              {next && (
                <button
                  disabled={find.isPending}
                  onClick={() => find.mutate(next)}
                >
                  Load more
                </button>
              )}
            </div>
            <div className="mx-reader">
              {selected && (
                <button onClick={() => select("")}>
                  <ArrowLeft />
                  Back to list
                </button>
              )}
              {!checked.length && !selected && (
                <p>
                  {id
                    ? "Message unavailable."
                    : "Select a message to read. Use J / K to navigate and C to compose."}
                </p>
              )}
              {checked.length > 0 && (
                <button onClick={() => check([])}>
                  Clear {checked.length} selected
                </button>
              )}
              {(checked.length > 0 || selected) && (
                <fieldset
                  disabled={action.isPending || update.isPending}
                  className="mx-row"
                >
                  {!checked.length && selected && (
                    <button
                      disabled={pin.isPending || !pins.data}
                      onClick={() => pin.mutate(id)}
                    >
                      {pinned.has(id) ? "Unpin in MailOS" : "Pin in MailOS"}
                    </button>
                  )}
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
                          aria-label="Snooze in MailOS"
                          value=""
                          disabled={snooze.isPending}
                          onChange={(e) =>
                            snooze.mutate(
                              Date.now() + Number(e.target.value) * 3600000,
                            )
                          }
                        >
                          <option value="" disabled>
                            Snooze in MailOS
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
                        {(remove ? "Unmark " : "Mark ") + label.toLowerCase()}
                      </button>
                    );
                  })}
                  <button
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
                  {custom.length > 0 && (
                    <select
                      value=""
                      aria-label="Remove label"
                      onChange={(e) => modify({ remove: [e.target.value] })}
                    >
                      <option value="" disabled>
                        Remove label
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
              {selected && (
                <MailBrief
                  key={selected.id}
                  thread={thread}
                  message={selected}
                  engine={engine.data}
                  insert={(body) => reply(selected, false, body)}
                />
              )}
              {conversation.isFetching && <p>Retrieving conversation…</p>}
              {conversation.error && (
                <p role="alert">
                  Showing cached messages. {conversation.error.message}
                </p>
              )}
              {visible.length < thread.length && (
                <button onClick={() => showThread(threadLimit + 10)}>
                  Show earlier replies ({thread.length - visible.length})
                </button>
              )}
              {visible.map((m) => (
                <details key={m.id} className="mx-entry" open={m.id === id}>
                  <summary>{m.subject || "Untitled"}</summary>
                  <p>
                    {m.from} → {m.to}
                  </p>
                  {m.cc && <p>CC · {m.cc}</p>}
                  {m.replyTo && m.replyTo !== m.from && (
                    <p role="alert">
                      Reply-To · {m.replyTo}. Replies default to the sender.
                      Verify the address before sending.
                    </p>
                  )}
                  <small>
                    {date(m.date)} · {classify(m.subject, m.body)}
                  </small>
                  {duplicates.has(m.id) && (
                    <p>
                      Another loaded message has the same sender and Message-ID.
                      Review both before taking action.
                    </p>
                  )}
                  <MailBody text={m.body} />
                  {m.attachments.map((a) => (
                    <AttachmentView key={a.id} file={a} message={m.id} />
                  ))}
                  <div className="mx-row">
                    {m.labels.includes("DRAFT") && (
                      <button
                        disabled={prepare.isPending}
                        onClick={() => prepare.mutate({ m, edit: true })}
                      >
                        Edit draft
                      </button>
                    )}
                    {!!m.attachments.length && (
                      <button
                        disabled={prepare.isPending}
                        onClick={() => prepare.mutate({ m, edit: false })}
                      >
                        Forward with files
                      </button>
                    )}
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

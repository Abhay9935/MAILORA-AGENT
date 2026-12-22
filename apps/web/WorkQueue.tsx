import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  BadgeCheck,
  BriefcaseBusiness,
  Check,
  Clock3,
  Inbox,
  ListChecks,
  Pause,
  Pencil,
  Play,
  Plus,
  Route,
  Workflow,
} from "lucide-react";
import { ruleSchema, type Rule, type Item } from "../api/enginePolicy";
import { api, refresh } from "./shared";
import { Source, when } from "./WorkHistory";
import { Panel } from "./MailUtils";
import "./Mail.css";
import { Options, ParseRule, RulePreview } from "./WorkRules";
import "./Work.css";

const queues = {
  Tasks: {
    kind: "task",
    icon: ListChecks,
    description: "Organize your next actions and review upcoming deadlines.",
  },
  Workflows: {
    kind: "workflow",
    icon: Route,
    description:
      "Set an objective and a reminder. At the scheduled time a proposed task goes to your Attention Center.",
  },
  Automations: {
    kind: "rule",
    icon: Workflow,
    description:
      "Match incoming subjects to propose tasks. Your agent mode determines what happens next.",
  },
  "Attention Center": {
    kind: "attention",
    icon: Inbox,
    description:
      "Review proposals before adding them to Tasks. Approval never sends email or accepts an offer.",
  },
  Commitments: {
    kind: "commitment",
    icon: BadgeCheck,
    description:
      "Potential promises from conversations. Check the original wording before creating a task.",
  },
  Opportunities: {
    kind: "opportunity",
    icon: BriefcaseBusiness,
    description:
      "Review potential offers, internships and collaborations found in your inbox.",
  },
} as const;
type Queue = (typeof queues)[keyof typeof queues];
type Editor = { type: "new" | "edit" | "snooze"; item?: Item };
const terminal = new Set(["completed", "cancelled", "dismissed", "rejected"]);
function localDate(ms: number) {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function Form({
  dialog,
  kind,
  items,
  busy,
  close,
  save,
  error,
}: {
  dialog: Editor;
  kind: Queue["kind"];
  items: Item[];
  busy: boolean;
  close: () => void;
  save: (data: object) => void;
  error?: string;
}) {
  const { item, type } = dialog;
  const rule = kind === "rule",
    workflow = kind === "workflow",
    snooze = type === "snooze";
  const [options, change] = useState<Rule>(item?.rule ?? {});
  const [title, setTitle] = useState(item?.title ?? "");
  const [responsible, assign] = useState(item?.responsible ?? "");
  const [repeat, setRepeat] = useState(0);
  const [detail, setDetail] = useState(item?.detail ?? "");
  const [date, setDate] = useState(
    snooze
      ? localDate(Date.now() + 3600000)
      : item?.due
        ? localDate(item.due)
        : "",
  );
  const duplicate =
    rule &&
    items.some(
      (i) =>
        i.id !== item?.id &&
        i.kind === "rule" &&
        !terminal.has(i.state) &&
        i.title.toLowerCase() === title.trim().toLowerCase() &&
        JSON.stringify(ruleSchema.parse(i.rule ?? {})) ===
          JSON.stringify(ruleSchema.safeParse(options).data),
    );
  const invalid = rule && !ruleSchema.safeParse(options).success;
  const valid =
    snooze ||
    Boolean(title.trim() && (!rule || detail.trim()) && !duplicate && !invalid);
  const heading = snooze
    ? "Snooze reminder"
    : (item ? "Edit " : "New ") + (rule ? "automation" : (item?.kind ?? kind));
  return (
    <Panel
      title={heading}
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="wk-stack wk-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid || busy) return;
          const due = date ? new Date(date).getTime() : null;
          if (snooze) {
            save({ action: "snooze", id: item!.id, due });
            return;
          }
          const fields = {
            ...(rule ? { rule: options } : {}),
            ...(workflow && !item && repeat
              ? { repeat: { days: repeat, remaining: repeat === 1 ? 7 : 4 } }
              : {}),
            ...(item?.risk === "commitment" && responsible.trim()
              ? { responsible }
              : {}),
            title: title.trim(),
            detail: detail.trim(),
            due,
          };
          save(
            item
              ? { id: item.id, action: "edit", ...fields }
              : { kind, ...fields },
          );
        }}
      >
        {!snooze && (
          <>
            {item?.risk === "commitment" && (
              <label>
                Responsible person
                <input
                  value={responsible}
                  maxLength={200}
                  onChange={(e) => assign(e.target.value)}
                />
              </label>
            )}
            {rule && (
              <ParseRule
                apply={(subject, task) => {
                  setTitle(subject);
                  setDetail(task);
                }}
              />
            )}
            <label>
              {rule
                ? "When the subject contains"
                : workflow
                  ? "Objective"
                  : "Title"}
              <input
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              {rule
                ? "Propose this task"
                : workflow
                  ? "Next action"
                  : "Details"}
              <textarea
                rows={3}
                required={rule}
                maxLength={rule ? 200 : 1000}
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
              />
            </label>
            {rule && (
              <p role="status">
                {duplicate
                  ? "An identical rule already uses these settings. Edit the existing rule or choose another keyword."
                  : valid
                    ? "Matching “" +
                      title.trim() +
                      "” will propose “" +
                      detail.trim() +
                      "” under your current agent mode."
                    : "Enter a literal keyword or phrase and a task title."}
              </p>
            )}
          </>
        )}
        {rule && !snooze && <Options value={options} change={change} />}
        {invalid && (
          <p role="alert">Check the address, conditions and time range.</p>
        )}
        {rule && valid && !snooze && (
          <RulePreview
            ruleOptions={options}
            title={title.trim()}
            detail={detail.trim()}
            others={items.filter((i) => i.id !== item?.id)}
          />
        )}
        {workflow && !item && (
          <label>
            Repeat private review
            <select
              value={repeat}
              onChange={(e) => setRepeat(Number(e.target.value))}
            >
              <option value={0}>Once</option>
              <option value={1}>Every 24 hours · 7 reviews</option>
              <option value={7}>Every 7 days · 4 reviews</option>
            </select>
          </label>
        )}
        {snooze && item?.due && (
          <p>Snoozing replaces the current due date of {when(item.due)}.</p>
        )}
        {(!rule || snooze) && (
          <label>
            {snooze ? "Snooze until" : workflow ? "Review at" : "Due"} ·{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone}
            <input
              type="datetime-local"
              required={workflow || snooze}
              min={
                snooze || workflow ? localDate(Date.now() + 60000) : undefined
              }
              max="2099-12-31T00:00"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="wk-tools">
          <button className="btn primary" disabled={!valid || busy}>
            {busy
              ? "Saving…"
              : snooze
                ? "Snooze"
                : item
                  ? "Save changes"
                  : "Create"}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={close}>
            Cancel
          </button>
        </div>
      </form>
    </Panel>
  );
}

export function QueueView({ items, page }: { items: Item[]; page: string }) {
  const { kind, icon: Icon, description } = queues[page as keyof typeof queues];
  const [tab, setTab] = useState("Open");
  const [search, setSearch] = useState("");
  useEffect(() => {
    function locate() {
      const params = new URLSearchParams(location.hash.split("?")[1]);
      const item = items.find(
        (i) => i.id === params.get("item") && i.kind === kind,
      );
      if (!item) return;
      setTab(terminal.has(item.state) ? "History" : "Open");
      setSearch(item.title);
      history.replaceState(null, "", "#" + encodeURIComponent(page));
    }
    locate();
    window.addEventListener("hashchange", locate);
    return () => window.removeEventListener("hashchange", locate);
  }, [items, kind, page]);
  const [dialog, setDialog] = useState<Editor | null>(null);
  const mutation = useMutation({
    mutationFn: (data: object) => api("/engine", data),
    onSuccess: async () => {
      setDialog(null);
      await refresh();
    },
  });
  function edit(editor: Editor) {
    mutation.reset();
    setDialog(editor);
  }
  const selectable = items.filter(
    (i) =>
      i.kind === kind ||
      (kind === "commitment" && i.risk === "commitment") ||
      (kind === "attention" && ["commitment", "opportunity"].includes(i.kind)),
  );
  const rows = selectable.filter(
    (i) =>
      (tab === "History" ? terminal.has(i.state) : !terminal.has(i.state)) &&
      (i.title + " " + i.detail + " " + (i.tag ?? ""))
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  if (tab === "Open")
    rows.sort(
      (a, b) =>
        Number(!!b.vip) - Number(!!a.vip) ||
        (a.due ?? Infinity) - (b.due ?? Infinity) ||
        b.created - a.created,
    );
  const canAdd = ["task", "workflow", "rule"].includes(kind);
  const busy = mutation.isPending;
  return (
    <section className="wk-stack">
      <p>{description}</p>
      <div className="wk-tools">
        {["Open", "History"].map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            className="btn"
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
        <input
          type="search"
          placeholder="Filter by text"
          aria-label="Filter by text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {canAdd && (
          <button
            className="btn primary wk-add"
            disabled={busy}
            onClick={() => {
              setTab("Open");
              setSearch("");
              edit({ type: "new" });
            }}
          >
            <Plus size={16} /> New {kind === "rule" ? "automation" : kind}
          </button>
        )}
      </div>
      {!dialog && mutation.error && (
        <p role="alert">{mutation.error.message}</p>
      )}
      {!dialog && mutation.isSuccess && <p role="status">Changes saved.</p>}
      {!rows.length && (
        <section className="card wk-empty">
          <Icon size={32} />
          <h2>
            {search
              ? "No matches"
              : tab === "History"
                ? "No past items"
                : canAdd
                  ? "No open " + page.toLowerCase()
                  : "Nothing to review"}
          </h2>
          <p>
            {search
              ? "Try a different filter."
              : tab === "History"
                ? "Closed items appear here."
                : canAdd
                  ? "Use the new " +
                    (kind === "rule" ? "automation" : kind) +
                    " button to get started."
                  : "New proposals appear here after mailbox processing."}
          </p>
        </section>
      )}
      {rows.map((item) => {
        const { id, title, detail, due, state, source } = item;
        const active = state === "active",
          review = state === "review";
        const run = (action: string) => mutation.mutate({ id, action });
        return (
          <article className="card wk-entry" key={id}>
            <div className="wk-tools">
              <span className="wk-status">{state}</span>
              {kind === "attention" && <span>{item.kind}</span>}
              {due && (
                <time
                  className={
                    !terminal.has(state) && due < Date.now() ? "wk-overdue" : ""
                  }
                >
                  {state === "snoozed"
                    ? "Until"
                    : due < Date.now() && !terminal.has(state)
                      ? "Overdue"
                      : "Due"}{" "}
                  · {when(due)}
                </time>
              )}
              {item.repeat && !terminal.has(state) && (
                <span>
                  Every {item.repeat.days === 1 ? "24 hours" : "7 days"} ·{" "}
                  {item.repeat.remaining} reviews left
                </span>
              )}
              {item.vip && <strong>VIP</strong>}
              {item.tag && <span className="wk-status">#{item.tag}</span>}
              {item.risk && <span className="wk-status">{item.risk}</span>}
              <Source id={source} />
            </div>
            <h2>
              {kind === "rule" ? "Subject contains “" + title + "”" : title}
            </h2>
            {item.rule && Object.keys(item.rule).length > 0 && (
              <p>
                {Object.entries(item.rule)
                  .map(
                    ([k, v]) =>
                      k +
                      " · " +
                      (["after", "before"].includes(k)
                        ? when(Number(v))
                        : String(v)),
                  )
                  .join("  /  ")}
              </p>
            )}
            {item.responsible && (
              <p>
                {review ? "Possible responsibility" : "Tracked for"} ·{" "}
                {item.responsible}
              </p>
            )}
            {item.evidence && (
              <blockquote className="border-l-2 pl-3">
                “{item.evidence}”
              </blockquote>
            )}
            {detail && !(item.risk === "commitment" && !review) && (
              <p>
                {kind === "rule" ? "Propose task · " : ""}
                {detail}
              </p>
            )}
            {!terminal.has(state) && (
              <fieldset disabled={busy} className="wk-tools">
                {review && (
                  <>
                    <button
                      className="btn primary"
                      onClick={() => run("approve")}
                    >
                      <Check size={15} /> Approve as task
                    </button>
                    <button className="btn" onClick={() => run("reject")}>
                      Reject
                    </button>
                    <button className="btn" onClick={() => run("dismiss")}>
                      Dismiss
                    </button>
                  </>
                )}
                {active && kind !== "rule" && (
                  <button className="btn" onClick={() => run("complete")}>
                    <Check size={15} /> Complete
                  </button>
                )}
                {active && (kind === "workflow" || kind === "rule") && (
                  <button className="btn" onClick={() => run("pause")}>
                    <Pause size={15} /> Pause
                  </button>
                )}
                {state === "snoozed" || state === "paused" ? (
                  <button className="btn" onClick={() => run("resume")}>
                    <Play size={15} /> Resume
                  </button>
                ) : (
                  <>
                    <button
                      className="btn"
                      onClick={() => edit({ type: "edit", item })}
                    >
                      <Pencil size={15} /> Edit
                    </button>
                    {kind !== "rule" && (
                      <button
                        className="btn"
                        onClick={() => edit({ type: "snooze", item })}
                      >
                        <Clock3 size={15} /> Snooze
                      </button>
                    )}
                  </>
                )}
                {!review && (
                  <button
                    className="btn"
                    onClick={() => {
                      if (
                        window.confirm(
                          "Cancel this item and move it to history?",
                        )
                      )
                        run("cancel");
                    }}
                  >
                    Cancel
                  </button>
                )}
              </fieldset>
            )}
          </article>
        );
      })}
      {dialog && (
        <Form
          dialog={dialog}
          kind={kind}
          items={items}
          busy={busy}
          close={() => {
            mutation.reset();
            setDialog(null);
          }}
          save={(data) => mutation.mutate(data)}
          error={mutation.error?.message}
        />
      )}
    </section>
  );
}

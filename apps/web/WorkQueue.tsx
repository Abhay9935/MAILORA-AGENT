import { useRef, useState } from "react";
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
import type { Item } from "../api/enginePolicy";
import { api, client } from "./shared";
import { Source, when } from "./WorkHistory";
import { Panel } from "./MailUtils";
import "./Mail.css";
import { ParseRule, RulePreview } from "./WorkRules";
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
  const [multi, setMulti] = useState(false);
  const [title, setTitle] = useState(item?.title ?? "");
  const [detail, setDetail] = useState(item?.detail ?? "");
  const steps = multi
    ? detail
        .split(/\n/)
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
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
        i.title.toLowerCase() === title.trim().toLowerCase(),
    );
  const valid =
    snooze ||
    ((!steps ||
      (steps.length >= 2 &&
        steps.length <= 10 &&
        steps.every((s) => s.length <= 200))) &&
      Boolean(title.trim() && (!rule || detail.trim()) && !duplicate));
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
          const fields = { title: title.trim(), detail: detail.trim(), due };
          save(
            item
              ? { id: item.id, action: "edit", ...fields }
              : { kind, ...fields, sequence: steps },
          );
        }}
      >
        <fieldset className="wk-stack min-w-0" disabled={busy} inert={busy}>
          {!snooze && (
            <>
              {workflow && !item && (
                <label>
                  <input
                    type="checkbox"
                    checked={multi}
                    onChange={(e) => setMulti(e.target.checked)}
                  />{" "}
                  Schedule 2–10 steps, up to 200 characters each and 1,000
                  total. Reviews start at the chosen time and repeat every 24
                  hours, even if a previous review is open.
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
                    ? multi
                      ? "Steps, one per line"
                      : "Next action"
                    : "Details"}
                <textarea
                  rows={3}
                  required={rule}
                  maxLength={rule ? 200 : 1000}
                  value={detail}
                  onChange={(e) => setDetail(e.target.value)}
                />
              </label>
              {steps && (
                <p role="status">
                  {steps.length} of 10 steps · {detail.length} of 1,000
                  characters.
                  {steps.length < 2
                    ? " Add at least two steps, one per line."
                    : steps.length > 10
                      ? " Remove extra steps."
                      : ""}
                  {steps.some((step) => step.length > 200) &&
                    " Shorten step " +
                      (steps.findIndex((step) => step.length > 200) + 1) +
                      " to 200 characters."}
                </p>
              )}
              {rule && (
                <p role="status">
                  {duplicate
                    ? "A rule already uses this keyword. Edit the existing rule or choose another keyword."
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
          {rule && valid && !snooze && (
            <RulePreview
              title={title.trim()}
              detail={detail.trim()}
              others={items.filter((i) => i.id !== item?.id)}
            />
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
                required={workflow || snooze || !!item?.replyThread}
                min={
                  snooze || workflow ? localDate(Date.now() + 60000) : undefined
                }
                max="2099-12-31T00:00"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          )}
        </fieldset>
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
  const [dialog, setDialog] = useState<Editor | null>(null);
  const emptyHeading = useRef<HTMLHeadingElement>(null);
  const headings = useRef(new Map<string, HTMLHeadingElement>());
  const mutation = useMutation({
    mutationFn: (data: object) => api<Item>("/engine", data),
    onSuccess: async (item) => {
      const index = rows.findIndex((row) => row.id === item.id);
      const next = rows[index + 1] || rows[index - 1];
      setDialog(null);
      await client.invalidateQueries({ queryKey: ["/engine"] });
      // A completed or approved row disappears. Keep keyboard users in the queue.
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const target =
          headings.current.get(item.id) ||
          (next && headings.current.get(next.id)) ||
          emptyHeading.current;
        target?.focus();
      });
    },
  });
  function edit(editor: Editor) {
    mutation.reset();
    setDialog(editor);
  }
  const selectable = items.filter(
    (i) =>
      i.kind === kind ||
      (kind === "attention" && ["commitment", "opportunity"].includes(i.kind)),
  );
  const rows = selectable.filter(
    (i) =>
      (tab === "History" ? terminal.has(i.state) : !terminal.has(i.state)) &&
      (i.title + " " + i.detail)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const target = new URLSearchParams(location.hash.split("?")[1]).get("item");
  if (tab === "Open")
    rows.sort(
      (a, b) =>
        Number(b.id === target) - Number(a.id === target) ||
        (a.due ?? Infinity) - (b.due ?? Infinity) ||
        b.created - a.created,
    );
  const canAdd = ["task", "workflow", "rule"].includes(kind);
  const busy = mutation.isPending;
  return (
    <section className="wk-stack">
      <p>
        {description}{" "}
        {kind === "rule" && (
          <a href="#Agent%20Control%20Center">Review agent permissions</a>
        )}
      </p>
      <div className="wk-tools wk-controls">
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
      {!dialog && mutation.isSuccess && (
        <p role="status">
          Changes saved.{" "}
          {terminal.has(mutation.data.state) && tab === "Open" && (
            <button className="wk-toggle" onClick={() => setTab("History")}>
              View history
            </button>
          )}
          {"action" in mutation.variables &&
            mutation.variables.action === "approve" && (
              <a href={"#Tasks?item=" + encodeURIComponent(mutation.data.id)}>
                View task
              </a>
            )}
        </p>
      )}
      {!rows.length && (
        <section className="card wk-empty">
          <Icon size={32} />
          <h2 tabIndex={-1} ref={emptyHeading}>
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
              <Source context={title} id={source} />
            </div>
            <h2
              tabIndex={-1}
              ref={(node) => {
                if (node) headings.current.set(id, node);
                else headings.current.delete(id);
              }}
            >
              {kind === "rule" ? "Subject contains “" + title + "”" : title}
            </h2>
            {item.sequence ? (
              <ol>
                {item.sequence.map((s, i) => (
                  <li key={i}>
                    {i + 1}. {s} {i < (item.step || 0) ? "· proposed" : ""}
                  </li>
                ))}
              </ol>
            ) : (
              detail && (
                <p>
                  {kind === "rule" ? "Propose task · " : ""}
                  {detail}
                </p>
              )
            )}
            {!terminal.has(state) && (
              <fieldset
                aria-label={"Actions for " + title}
                disabled={busy}
                className="wk-tools wk-actions"
              >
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
                  <button
                    className="btn wk-complete"
                    onClick={() => run("complete")}
                  >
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
                    {!item.sequence && (
                      <button
                        className="btn"
                        onClick={() => edit({ type: "edit", item })}
                      >
                        <Pencil size={15} /> Edit
                      </button>
                    )}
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

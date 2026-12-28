import { useState } from "react";
import { Activity, ArrowUpRight, History } from "lucide-react";
import type { EngineSnapshot } from "../api/enginePolicy";
import "./WorkHistory.css";
import { report, csv, dayKey } from "./reports/report";

export function Source({ id, context }: { id?: string; context: string }) {
  return id ? (
    <a
      aria-label={"Source email for " + context}
      className="wk-source"
      href={"#Smart%20Inbox?message=" + encodeURIComponent(id)}
    >
      Source email <ArrowUpRight size={14} />
    </a>
  ) : null;
}

export function when(ms: number) {
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
function label(raw: string) {
  return raw.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ");
}
function countBy(keys: string[]) {
  const groups = new Map<string, number>();
  for (const key of keys) groups.set(key, (groups.get(key) ?? 0) + 1);
  return Array.from(groups).sort((a, b) => b[1] - a[1]);
}
function Distribution({ title, values }: { title: string; values: string[] }) {
  return (
    <section className="card wk-distribution">
      <h2>{title}</h2>
      {!values.length && <p>Nothing recorded yet.</p>}
      {countBy(values).map(([key, count]) => (
        <div key={key}>
          <span>{label(key)}</span>
          <strong>{count}</strong>
          <progress aria-label={key} max={values.length} value={count} />
        </div>
      ))}
    </section>
  );
}

export function Analytics({ data: source }: { data: EngineSnapshot }) {
  const [start, from] = useState(""),
    [end, to] = useState("");
  const invalid = !!start && !!end && start > end;
  const data = report(source, start, end);
  function download() {
    const url = URL.createObjectURL(
      new Blob([csv(data)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "mailora-report.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const inbox = data.activity.filter((e) => e.agent === "Inbox");
  const resolved = data.stats.approvals + data.stats.rejections;
  const workflows = data.items.filter((i) => i.kind === "workflow");
  const tasks = data.items.filter((i) => i.kind === "task");
  return (
    <div className="wk-stack">
      <section className="card wk-stack">
        <h2>Activity report</h2>
        <div className="wk-tools">
          <label>
            From{" "}
            <input
              type="date"
              value={start}
              onChange={(e) => from(e.target.value)}
            />
          </label>
          <label>
            Through{" "}
            <input
              type="date"
              value={end}
              onChange={(e) => to(e.target.value)}
            />
          </label>
          <button
            onClick={() => {
              from("");
              to("");
            }}
          >
            Reset dates
          </button>
          <button
            className="btn"
            disabled={invalid || !(data.items.length + data.activity.length)}
            onClick={download}
          >
            Download CSV
          </button>
        </div>
        {invalid && (
          <p role="alert">Choose an end date on or after the start date.</p>
        )}
        <p>
          Local dates use event time and record creation time. Export includes
          categories and outcomes only.{" "}
          {start || end
            ? "All-time job totals are hidden while filtering."
            : "Job counts include all retained jobs."}
        </p>
      </section>
      <p>
        Based on {data.items.length} recent records and {data.activity.length}{" "}
        logged events.
      </p>
      <div className="wk-totals">
        <div className="card">
          <span>Processed inbox mail</span>
          <strong>{inbox.length}</strong>
        </div>
        <div className="card">
          <span>Auto-created tasks</span>
          <strong>{inbox.filter((e) => e.result === "active").length}</strong>
        </div>
        {resolved > 0 && (
          <div className="card">
            <span>Rejection rate</span>
            <strong>
              {(data.stats.rejections / resolved).toLocaleString(undefined, {
                style: "percent",
                maximumFractionDigits: 1,
              })}
            </strong>
            <small>Of approved or rejected proposals</small>
          </div>
        )}
        {Object.entries(data.stats).map(([key, count]) => (
          <div key={key} className="card">
            <span>
              {["approvals", "rejections", "decisions"].includes(key)
                ? label(key)
                : "Jobs · " + label(key)}
            </span>
            <strong>{count.toLocaleString()}</strong>
          </div>
        ))}
      </div>
      <div className="wk-charts">
        <Distribution
          title="Events by day"
          values={data.activity.map((e) => dayKey(e.at))}
        />
        <Distribution
          title="Inbox categories"
          values={inbox.map((e) => e.action)}
        />
        <Distribution
          title="Inbox outcomes"
          values={inbox.map((e) => e.result)}
        />
        <Distribution
          title="Actions by agent"
          values={data.activity.map((e) => e.agent)}
        />
        <Distribution
          title="Action results"
          values={data.activity.map((e) => e.result)}
        />
        <Distribution
          title="Tasks by status"
          values={tasks.map((i) => i.state)}
        />
        <Distribution
          title="Workflows by status"
          values={workflows.map((i) => i.state)}
        />
      </div>
    </div>
  );
}

export function Timeline({ data }: { data: EngineSnapshot }) {
  const [agent, setAgent] = useState("");
  const [action, setAction] = useState("");
  const [result, setResult] = useState("");
  const [workflow, setWorkflow] = useState("");
  const workflows = data.items.filter(
    (i) => i.kind === "workflow" || i.kind === "rule",
  );
  const [date, setDate] = useState("");
  const events = data.activity.filter(
    (e) =>
      (!workflow || e.reason.includes(workflow)) &&
      (!agent || e.agent === agent) &&
      (!result || e.result === result) &&
      (!action || e.action === action) &&
      (!date ||
        new Date(e.at).toDateString() ===
          new Date(date + "T00:00").toDateString()),
  );
  function filter(
    key: "agent" | "action" | "result",
    choice: string,
    update: (v: string) => void,
  ) {
    return (
      <select
        aria-label={"Filter by " + key}
        value={choice}
        onChange={(e) => update(e.target.value)}
      >
        <option value="">All {key}s</option>
        {Array.from(new Set(data.activity.map((e) => e[key])))
          .sort()
          .map((name) => (
            <option key={name}>{name}</option>
          ))}
      </select>
    );
  }
  return (
    <div className="wk-stack">
      <div className="wk-tools">
        {filter("agent", agent, setAgent)}
        {Boolean(workflows.length || workflow) && (
          <select
            aria-label="Filter by workflow or rule"
            value={workflow}
            onChange={(e) => setWorkflow(e.target.value)}
          >
            <option value="">All workflows and rules</option>
            {workflows.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title}
              </option>
            ))}
          </select>
        )}
        {filter("action", action, setAction)}
        {filter("result", result, setResult)}
        <input
          type="date"
          aria-label="Filter by local date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        {(agent || action || date || result || workflow) && (
          <button
            className="btn"
            onClick={() => {
              setAgent("");
              setAction("");
              setDate("");
              setWorkflow("");
              setResult("");
            }}
          >
            Reset
          </button>
        )}
      </div>
      <section className="card">
        <h2 className="wk-tools">
          <History size={18} /> Recent activity · {events.length}
        </h2>
        {!events.length && (
          <p>
            {data.activity.length
              ? "No events match these filters."
              : "Agent decisions will appear here after processing begins."}
          </p>
        )}
        <ol className="wk-timeline">
          {events.map((e, i) => (
            <li key={i}>
              <div className="wk-mark">
                <Activity size={16} />
              </div>
              <div>
                <div className="wk-tools">
                  <b>{e.agent}</b>
                  <span>{label(e.action)}</span>
                  <span className="wk-status">{label(e.result)}</span>
                </div>
                <p>{e.reason}</p>
                <Source
                  context={[e.agent, label(e.action), when(e.at)].join(" · ")}
                  id={e.source}
                />
              </div>
              <time dateTime={new Date(e.at).toISOString()}>{when(e.at)}</time>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

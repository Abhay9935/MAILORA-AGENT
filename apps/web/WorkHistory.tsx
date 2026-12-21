import { useState } from "react";
import { Activity, ArrowUpRight, History } from "lucide-react";
import type { EngineSnapshot } from "../api/enginePolicy";
import "./WorkHistory.css";

export function Source({ id }: { id?: string }) {
  return id ? (
    <a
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

export function Analytics({ data }: { data: EngineSnapshot }) {
  const workflows = data.items.filter((i) => i.kind === "workflow");
  const tasks = data.items.filter((i) => i.kind === "task");
  return (
    <div className="wk-stack">
      <p>
        Based on {data.items.length} recent records and {data.activity.length}{" "}
        logged events. Counts reflect the available history.
      </p>
      <div className="wk-totals">
        {Object.entries(data.stats).map(([key, count]) => (
          <div key={key} className="card">
            <span>{label(key)}</span>
            <strong>{count.toLocaleString()}</strong>
          </div>
        ))}
      </div>
      <div className="wk-charts">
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
  const [date, setDate] = useState("");
  const events = data.activity.filter(
    (e) =>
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
        {filter("action", action, setAction)}
        {filter("result", result, setResult)}
        <input
          type="date"
          aria-label="Filter by local date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        {(agent || action || date || result) && (
          <button
            className="btn"
            onClick={() => {
              setAgent("");
              setAction("");
              setDate("");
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
                <Source id={e.source} />
              </div>
              <time dateTime={new Date(e.at).toISOString()}>{when(e.at)}</time>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

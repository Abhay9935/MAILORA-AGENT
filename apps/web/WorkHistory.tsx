import { responseTimes, type Timing } from "./WorkStats";
import type { Journey } from "../api/journeysPolicy";
import { useMutation } from "@tanstack/react-query";
import { api, refresh, useData } from "./shared";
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

function Resources() {
  const mail = useData<Timing[]>("/google/messages");
  const journeys = useData<Journey[]>("/journeys");
  const system = useData<{
    budget: {
      limits: Record<string, number>;
      counters: Record<string, number>;
    };
  }>("/status");
  const ai = useData<{ used: number; limit: number }>("/ai");
  const budget = system.data?.budget;
  const sample = mail.data ? responseTimes(mail.data) : null;
  const entries = Object.entries(budget?.limits ?? {}).map(([name, max]) => ({
    name,
    max,
    value: budget!.counters[name],
  }));
  if (ai.data)
    entries.push({
      name: "Workers AI requests",
      max: ai.data.limit,
      value: ai.data.used,
    });
  return (
    <>
      {[mail, journeys, system, ai].some((q) => q.error) && (
        <p role="alert">Some activity measurements could not be loaded.</p>
      )}
      <div className="wk-charts">
        {sample && (
          <section className="card wk-entry">
            <h2>Response time</h2>
            <strong>
              {sample.meanMinutes === null
                ? "No paired replies"
                : sample.meanMinutes.toLocaleString() + " min average"}
            </strong>
            <p>
              {sample.received} received messages · {sample.replies} replies
            </p>
            <p>
              From the first pending message to the next sent reply in its
              thread. Uses up to 150 cached messages and excludes spam, trash
              and drafts.
            </p>
          </section>
        )}
        {journeys.data && (
          <Distribution
            title="Follow-up outcomes"
            values={journeys.data.map((j) => j.state)}
          />
        )}
      </div>
      {entries.length > 0 && (
        <section className="card wk-distribution">
          <h2>Resource use today · UTC</h2>
          <p>
            Observed usage against local thresholds. Storage reflects the
            highest measured database size today. Check Cloudflare for account
            totals.
          </p>
          {entries.map(({ name, value, max }) => (
            <div key={name}>
              <span>{name}</span>
              <strong>
                {value.toLocaleString()} / {max.toLocaleString()}
              </strong>
              <progress
                aria-label={name}
                value={Math.min(value, max)}
                max={max}
              />
            </div>
          ))}
        </section>
      )}
    </>
  );
}

export function Analytics({ data }: { data: EngineSnapshot }) {
  const inbox = data.activity.filter((e) => e.agent === "Inbox");
  const resolved = data.stats.approvals + data.stats.rejections;
  const workflows = data.items.filter((i) => i.kind === "workflow");
  const tasks = data.items.filter((i) => i.kind === "task");
  return (
    <div className="wk-stack">
      <p>
        Based on {data.items.length} recent records and {data.activity.length}{" "}
        logged events. Job counts include all retained jobs.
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
      <Resources />
    </div>
  );
}

export function Timeline({ data }: { data: EngineSnapshot }) {
  const undo = useMutation({
    mutationFn: (revision: string) => api("/engine/undo", { revision }),
    onSuccess: async () => {
      await refresh();
    },
  });
  const revisions = new Map(data.items.map((i) => [i.id, i.revision]));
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
        {undo.error && <p role="alert">{undo.error.message}</p>}
        {undo.isSuccess && (
          <p role="status">Restored the previous local state.</p>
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
                <div className="wk-tools">
                  <Source id={e.source} />
                  {e.previous && (
                    <span>
                      {e.previous} → {e.result}
                    </span>
                  )}
                  {e.revision &&
                    e.itemId &&
                    revisions.get(e.itemId) === e.revision && (
                      <button
                        className="btn"
                        disabled={undo.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              "Restore this local item to its previous state? A restored automation can run again.",
                            )
                          )
                            undo.mutate(e.revision!);
                        }}
                      >
                        Undo {e.action}
                      </button>
                    )}
                </div>
              </div>
              <time dateTime={new Date(e.at).toISOString()}>{when(e.at)}</time>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

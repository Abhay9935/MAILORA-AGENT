import Journeys from "./Journeys";
import { useMutation } from "@tanstack/react-query";
import {
  CheckCircle2,
  Circle,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { EngineSnapshot, Failure } from "../api/enginePolicy";
import { api, refresh, useData } from "./shared";
import { Analytics, Timeline } from "./WorkHistory";
import { QueueView } from "./WorkQueue";

const modes = {
  Manual: "Review recommendations and decide which tasks to create.",
  Shadow: "Log proposed inbox actions without creating tasks or review items.",
  Assisted: "Queue task proposals in the Attention Center for approval.",
  Autonomous:
    "Create routine tasks automatically. Flag sensitive proposals for review.",
};
type Settings = {
  paused: boolean;
  mode: keyof typeof modes;
  dailyAI: number;
  hourlySends: number;
  reviewCategories: string[];
};

function Control() {
  const settings = useData<Settings>("/settings");
  const mutation = useMutation({
    mutationFn: (changes: Partial<Settings> | "process") =>
      changes === "process"
        ? api("/engine/tick", {})
        : api("/settings", changes),
    onSuccess: async () => {
      await refresh();
    },
  });
  if (settings.error) return <p role="alert">{settings.error.message}</p>;
  if (!settings.data) return <p role="status">Loading permissions…</p>;
  const { paused, mode } = settings.data;
  return (
    <div className="wk-stack">
      <section className="card wk-entry">
        <h2 className="wk-tools">
          <ShieldCheck size={19} /> Background processing{" "}
          <span className="wk-status">{paused ? "Paused" : "Enabled"}</span>
        </h2>
        <p>
          {paused
            ? "Resuming allows due deliveries and scheduled work to proceed."
            : "Pause to stop pending deliveries and agent work. Messages already in transit cannot be recalled."}
        </p>
        <div className="wk-tools">
          <button
            className="btn"
            disabled={mutation.isPending}
            onClick={() => {
              if (
                !paused ||
                window.confirm(
                  "Resume scheduled work, including queued deliveries?",
                )
              )
                mutation.mutate({ paused: !paused });
            }}
          >
            {paused ? <Play size={15} /> : <Pause size={15} />}
            {paused ? "Resume" : "Pause"}
          </button>
          <button
            className="btn"
            disabled={mutation.isPending || paused}
            onClick={() => mutation.mutate("process")}
          >
            <RefreshCw size={15} /> Process due work
          </button>
        </div>
      </section>
      <section className="card wk-entry">
        <h2>Inbox autonomy</h2>
        <p>
          These settings affect newly processed messages. Try Shadow first and
          review Agent Activity before enabling automatic task creation.
        </p>
        <div className="wk-charts">
          {(Object.keys(modes) as Array<keyof typeof modes>).map((name) => (
            <button
              key={name}
              className="wk-mode"
              disabled={mutation.isPending || mode === name}
              aria-pressed={mode === name}
              onClick={() => {
                if (
                  name === "Autonomous" &&
                  !window.confirm(
                    "Enable automatic tasks, approved reply monitors and authorized newsletter archive rules?",
                  )
                )
                  return;
                mutation.mutate({ mode: name });
              }}
            >
              <strong className="wk-tools">
                {mode === name ? (
                  <CheckCircle2 size={17} />
                ) : (
                  <Circle size={17} />
                )}
                {name}
              </strong>
              <span>{modes[name]}</span>
            </button>
          ))}
        </div>
        <p>
          Inbox rules cannot authorize replies, send attachments or delete
          messages. Review the original email before acting on suggestions.
        </p>
      </section>
      <form
        key={JSON.stringify(settings.data)}
        className="card wk-entry"
        onSubmit={(ev) => {
          ev.preventDefault();
          const data = new FormData(ev.currentTarget);
          mutation.mutate({
            hourlySends: Number(data.get("hourlySends")),
            dailyAI: Number(data.get("dailyAI")),
            reviewCategories: data.getAll("categories").map(String),
          });
        }}
      >
        <h2>Action limits</h2>
        <p>
          Deliveries above the hourly cap remain queued. Follow-ups escalate for
          review. Cloud AI falls back at its UTC daily limit.
        </p>
        <div className="row">
          <label>
            Deliveries per hour{" "}
            <input
              type="number"
              min={1}
              max={20}
              required
              name="hourlySends"
              defaultValue={settings.data.hourlySends}
            />
          </label>
          <label>
            Cloud requests per day{" "}
            <input
              type="number"
              min={0}
              max={20}
              required
              name="dailyAI"
              defaultValue={settings.data.dailyAI}
            />
          </label>
        </div>
        <p>
          Require review before automatic task creation for these categories.
          Sensitive requests, commitments and opportunities already require
          review.
        </p>
        <div className="row">
          {["task", "subscription", "other"].map((x) => (
            <label key={x}>
              <input
                type="checkbox"
                name="categories"
                defaultChecked={settings.data?.reviewCategories?.includes(x)}
                value={x}
              />
              {x}
            </label>
          ))}
        </div>
        <button className="btn" disabled={mutation.isPending}>
          Save limits
        </button>
      </form>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
      {mutation.isSuccess && (
        <p role="status">
          {mutation.variables === "process"
            ? "Processing cycle finished."
            : "Permissions saved."}
        </p>
      )}
    </div>
  );
}
function Exceptions({ failures }: { failures: Failure[] }) {
  const mutation = useMutation({
    mutationFn: (body: object) => api("/engine/recover", body),
    onSuccess: async () => {
      await refresh();
    },
  });
  return (
    <section className="wk-stack">
      {failures.map(({ id, updated, error, attempts }) => (
        <article key={id} className="card wk-entry">
          <h2>Inbox processing failed · {attempts} attempts</h2>
          <p>
            {error} · {new Date(updated).toLocaleString()}
          </p>
          <p>
            Retry schedules another inbox review. Dismiss closes this failure
            without modifying Gmail.
          </p>
          <div className="wk-tools">
            <a
              href={"#Smart%20Inbox?message=" + encodeURIComponent(id.slice(5))}
            >
              Source email
            </a>
            <button
              className="btn"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ id, updated, action: "retry" })}
            >
              Retry triage
            </button>
            <button
              className="btn"
              disabled={mutation.isPending}
              onClick={() =>
                mutation.mutate({ id, updated, action: "dismiss" })
              }
            >
              Dismiss
            </button>
          </div>
        </article>
      ))}
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
    </section>
  );
}
function Results({ page }: { page: string }) {
  const snapshot = useData<EngineSnapshot>("/engine");
  if (snapshot.error) return <p role="alert">{snapshot.error.message}</p>;
  if (!snapshot.data) return <p role="status">Loading recent work…</p>;
  if (page === "Analytics") return <Analytics data={snapshot.data} />;
  if (page === "Agent Activity") return <Timeline data={snapshot.data} />;
  return (
    <div className="wk-stack">
      {page === "Attention Center" && !!snapshot.data.failures?.length && (
        <Exceptions failures={snapshot.data.failures} />
      )}
      {page === "Workflows" && <Journeys />}
      <QueueView key={page} items={snapshot.data.items} page={page} />
    </div>
  );
}
export default function Work({ page }: { page: string }) {
  return page === "Agent Control Center" ? (
    <Control />
  ) : (
    <Results page={page} />
  );
}

import { useMutation } from "@tanstack/react-query";
import {
  CheckCircle2,
  Circle,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { EngineSnapshot } from "../api/enginePolicy";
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
type Settings = { paused: boolean; mode: keyof typeof modes };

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
          review <a href="#Agent%20Activity">Agent Activity</a> before enabling
          automatic task creation.
        </p>
        <p>
          Shadow does not pause previously scheduled deliveries or other
          background work. Use Pause above to stop pending deliveries and agent
          work.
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
                    "Allow automatic task creation for routine messages and subject rules?",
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
function Results({ page }: { page: string }) {
  const snapshot = useData<EngineSnapshot>("/engine");
  if (snapshot.error) return <p role="alert">{snapshot.error.message}</p>;
  if (!snapshot.data) return <p role="status">Loading recent work…</p>;
  if (page === "Analytics") return <Analytics data={snapshot.data} />;
  if (page === "Agent Activity") return <Timeline data={snapshot.data} />;
  return <QueueView key={page} items={snapshot.data.items} page={page} />;
}
export default function Work({ page }: { page: string }) {
  return page === "Agent Control Center" ? (
    <Control />
  ) : (
    <Results page={page} />
  );
}

import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Circle, ArrowUpRight } from "lucide-react";
import { api, refresh, useData } from "./shared";
import type { EngineSnapshot } from "../api/enginePolicy";
export default function Setup() {
  const g = useData("/google/status").data;
  const ai = useData("/ai").data;
  const s = useData("/settings").data;
  const e = useData<EngineSnapshot>("/engine").data;
  const shadow = useMutation({
    mutationFn: () => api("/settings", { mode: "Shadow" }),
    onSuccess: () => refresh(),
  });
  if (!g || !ai || !s || !e) return null;
  const evaluated = e.activity.filter(
    (x) => x.agent === "Inbox" && x.reason.startsWith("Shadow"),
  ).length;
  const steps = [
    [
      "Security",
      "Owner access",
      "Review retention, encryption and how to erase this workspace.",
      true,
    ],
    [
      "Integrations",
      "Connect Gmail",
      g.email || "Configure OAuth and authorize your primary address.",
      !!g.email,
    ],
    [
      "Settings",
      "Choose processing",
      "Rules work without an AI service. Cloud generation requires separate consent.",
      true,
    ],
    [
      "AI Assistant",
      "Pair local AI · optional",
      ai.paired
        ? "Device paired"
        : "Install Ollama on your computer and pair using a single-use code.",
      ai.paired,
    ],
    [
      "AI Memory",
      "Add preferences · optional",
      "Save tone, contact and language preferences. Set an expiration when needed.",
      false,
    ],
    [
      "Automations",
      "Choose categories · optional",
      "Preview conditions on your cached mail before activating a rule.",
      e.items.some((i) => i.kind === "rule" && i.state === "active"),
    ],
    [
      "Agent Control Center",
      "Review agent permissions",
      "Current mode · " +
        s.mode +
        ". Configure category approvals and hourly delivery limits.",
      false,
    ],
    [
      "Integrations",
      "Synchronize mail",
      g.lastSync
        ? "Last success · " + new Date(g.lastSync).toLocaleString()
        : "Start sync and choose recent or full history.",
      !!g.lastSync,
    ],
    [
      "Agent Activity",
      "Evaluate Shadow mode",
      evaluated +
        " recent Shadow decisions. Review outcomes before enabling automatic actions.",
      evaluated > 0,
    ],
    [
      "Agent Control Center",
      "Enable autonomy · optional",
      "Autonomous mode can create routine tasks and run explicitly approved external workflows.",
      s.mode === "Autonomous",
    ],
  ] as const;
  return (
    <details className="card">
      <summary className="font-semibold">
        Workspace setup · {g.email ? "Gmail connected" : "Gmail pending"}
      </summary>
      <p className="my-3">
        Start in Assisted mode for task proposals, or switch to Shadow before
        importing to log decisions without creating tasks. Switching modes does
        not reprocess previous mail.
      </p>
      <ol className="grid gap-3 sm:grid-cols-2">
        {steps.map(([path, title, detail, done], i) => (
          <li key={title} className="card">
            <a className="row" href={"#" + encodeURIComponent(path)}>
              {done ? (
                <CheckCircle2 size={16} aria-label="Complete" />
              ) : (
                <Circle size={16} aria-label="Review" />
              )}
              {i + 1}. {title}
              <ArrowUpRight size={14} />
            </a>
            <p>{detail}</p>
          </li>
        ))}
      </ol>
      {s.mode !== "Shadow" && (
        <button
          className="btn mt-3"
          disabled={shadow.isPending}
          onClick={() =>
            confirm(
              "Log future inbox decisions without creating tasks? Autonomous workflows will no longer be authorized to send.",
            ) && shadow.mutate()
          }
        >
          Start Shadow evaluation
        </button>
      )}
      {shadow.error && <p role="alert">{shadow.error.message}</p>}
    </details>
  );
}

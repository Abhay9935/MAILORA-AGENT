import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Clock3, ChevronRight } from "lucide-react";
import { api, refresh, useData } from "./shared";
import { templates, terminal, DAY, type Journey } from "../api/journeysPolicy";

type Message = {
  id: string;
  subject: string;
  to: string;
  labels: string[];
  date: number;
};
const date = (n: number) => new Date(n).toLocaleString();
function WatchForm() {
  const data = useData<Message[]>("/google/messages");
  const sent = data.data?.filter(
    (m) => m.labels.includes("SENT") && m.subject && m.to,
  );
  const create = useMutation({
    mutationFn: (body: object) => api("/journeys", body),
    onSuccess: () => refresh(),
  });
  if (data.error) return <p role="alert">{data.error.message}</p>;
  if (!sent) return <p>Loading recent mail…</p>;
  if (!sent.length)
    return (
      <p>Connect Gmail and sync recent sent messages to monitor replies.</p>
    );
  return (
    <form
      className="wk-form wk-stack"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        create.mutate({
          source: form.get("source"),
          objective: form.get("objective"),
          days: Number(form.get("days")),
          limit: Number(form.get("limit")),
          deadline: new Date(String(form.get("deadline"))).getTime(),
        });
      }}
    >
      <label>
        Sent email
        <select name="source" required style={{ maxWidth: "100%" }}>
          {sent.map((m) => (
            <option value={m.id} key={m.id}>
              {date(m.date)} · {m.to} · {m.subject}
            </option>
          ))}
        </select>
      </label>
      <label>
        What are you waiting for?
        <input
          name="objective"
          placeholder="Hear back about the project schedule"
          required
          maxLength={200}
        />
      </label>
      <div className="wk-tools">
        <label>
          Days between checks
          <input
            name="days"
            type="number"
            min={1}
            max={14}
            defaultValue={3}
            required
          />
        </label>
        <label>
          Maximum follow-ups
          <select name="limit">
            <option value="1">One</option>
            <option value="2">Two</option>
          </select>
        </label>
        <label>
          Stop by (local time)
          <input type="datetime-local" name="deadline" required />
        </label>
      </div>
      <p>
        Choose a deadline within 60 days. Only routine, one-to-one conversations
        are eligible. Starting a watch sends nothing.
      </p>
      <button className="btn primary" disabled={create.isPending}>
        Start watching
      </button>
      {create.isSuccess && (
        <p role="status">Watch created. Review each proposed message below.</p>
      )}
      {create.error && <p role="alert">{create.error.message}</p>}
    </form>
  );
}
function Watch({ j }: { j: Journey }) {
  const mutation = useMutation({
    mutationFn: (action: string) =>
      api("/journeys/change", {
        action,
        id: j.id,
        version: j.version,
        run: j.run,
        ...(action === "approve" ? { body: templates[j.sent], to: j.to } : {}),
      }),
    onSuccess: () => refresh(),
  });
  const active = !terminal.includes(j.state);
  const canApprove =
    ["waiting", "review"].includes(j.state) && j.sent < j.limit;
  return (
    <article className="card wk-entry" style={{ overflowWrap: "anywhere" }}>
      <h3 className="wk-tools">
        {j.objective} <span className="wk-status">{j.state}</span>
      </h3>
      <p>
        {j.to} · {j.subject}
      </p>
      <p>
        {j.sent} of {j.limit} sent · {j.history.at(-1)?.event}
      </p>
      {active && (
        <time>
          {j.state === "waiting" || j.state === "authorized"
            ? "Check " + date(j.due) + " · "
            : ""}
          Stop by {date(j.deadline)}
        </time>
      )}
      {(canApprove || j.state === "authorized") && (
        <p>
          <strong>Follow-up {j.sent + 1}</strong>
          <br />
          {templates[j.sent]}
        </p>
      )}
      <details>
        <summary>Action history</summary>
        {[...j.history].reverse().map((h, i) => (
          <p key={i}>
            {date(h.at)} · {h.event}
          </p>
        ))}
      </details>
      <fieldset className="wk-tools" disabled={mutation.isPending}>
        {canApprove && (
          <button
            className="btn primary"
            onClick={() => {
              if (
                window.confirm(
                  "Authorize one automatic email to " +
                    j.to +
                    " when due and unanswered?\n\n" +
                    templates[j.sent],
                )
              )
                mutation.mutate("approve");
            }}
          >
            Approve one follow-up
          </button>
        )}
        {active && j.state !== "dispatching" && (
          <>
            <button
              className="btn"
              onClick={() =>
                mutation.mutate(j.state === "paused" ? "resume" : "pause")
              }
            >
              {j.state === "paused" ? "Resume" : "Pause"}
            </button>
            <button className="btn" onClick={() => mutation.mutate("cancel")}>
              Cancel workflow
            </button>
          </>
        )}
        {!active && (
          <button
            className="btn"
            disabled={Date.now() < (j.history.at(-1)?.at || 0) + DAY}
            onClick={() => {
              if (
                window.confirm(
                  "Remove this closed workflow and its local history?",
                )
              )
                mutation.mutate("remove");
            }}
          >
            Remove after 24 hours
          </button>
        )}
      </fieldset>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
    </article>
  );
}
export default function Journeys() {
  const rows = useData<Journey[]>("/journeys");
  const [show, setShow] = useState(false);
  return (
    <div className="wk-stack">
      <section className="card wk-entry">
        <h2 className="wk-tools">
          <Clock3 size={18} />
          Reply monitoring
        </h2>
        <p>
          Watch for a response and stop when the thread changes. Each follow-up
          requires Autonomous mode and your approval. Pause a watch to revoke
          its approval.
        </p>
        <button
          className="btn"
          aria-expanded={show}
          onClick={() => setShow(!show)}
        >
          {show ? "Close form" : "Watch a sent email"}{" "}
          <ChevronRight size={15} />
        </button>
        {show && <WatchForm />}
      </section>
      {rows.error && <p role="alert">{rows.error.message}</p>}
      {rows.data?.map((j) => (
        <Watch key={j.run} j={j} />
      ))}
    </div>
  );
}

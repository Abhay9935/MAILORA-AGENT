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
      <Negotiations />
    </div>
  );
}

type Offer = import("../api/journeysQuotes").Deal & {
  review: boolean;
  excess: number;
};
function Price({ name, label }: { name: string; label: string }) {
  return (
    <label>
      {label}
      <input
        name={name}
        required
        inputMode="decimal"
        maxLength={12}
        pattern="[0-9]{1,9}([.][0-9]{1,2})?"
        placeholder="0.00"
      />
    </label>
  );
}
function minor(field: FormDataEntryValue | null) {
  const [whole, fraction = ""] = String(field).split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
function Negotiations() {
  const rows = useData<Offer[]>("/journeys/quotes");
  const messages = useData<Message[]>("/google/messages");
  const edit = useMutation({
    mutationFn: (body: object) => api("/journeys/quotes", body),
    onSuccess: () => refresh(),
  });
  return (
    <section className="card wk-entry">
      <h2>Negotiations</h2>
      <p>
        Record quoted prices against your buying ceiling or selling floor.
        Entries are private and never authorize a deal or a message.
      </p>
      <details>
        <summary>Track an offer</summary>
        <form
          className="wk-form wk-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget,
              data = new FormData(form);
            try {
              await edit.mutateAsync({
                title: data.get("title"),
                currency: data.get("currency"),
                side: data.get("side"),
                limit: minor(data.get("limit")),
                quote: minor(data.get("quote")),
                source: data.get("source") || undefined,
              });
              form.reset();
            } catch {
              /* Render mutation error below. */
            }
          }}
        >
          <label>
            Counterparty and scope
            <input name="title" maxLength={150} required />
          </label>
          <label>
            Supporting email
            <select name="source" style={{ maxWidth: "100%" }}>
              <option value="">No reference</option>
              {messages.data?.map((m) => (
                <option value={m.id} key={m.id}>
                  {date(m.date)} · {m.subject}
                </option>
              ))}
            </select>
          </label>
          <div className="wk-tools">
            <label>
              Limit applies to
              <select name="side">
                <option value="buy">Maximum purchase</option>
                <option value="sell">Minimum sale</option>
              </select>
            </label>
            <label>
              Currency
              <select name="currency">
                {["INR", "USD", "EUR", "GBP"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <Price label="Your limit" name="limit" />
            <Price label="Quoted price" name="quote" />
          </div>
          <button disabled={edit.isPending} className="btn primary">
            Track negotiation
          </button>
        </form>
      </details>
      {(rows.error || edit.error) && (
        <p role="alert">{(edit.error || rows.error)?.message}</p>
      )}
      {rows.data?.map((row) => {
        const amount = (v: number) => row.currency + " " + (v / 100).toFixed(2);
        const amend = (action: string, quote?: number) =>
          edit.mutate({ id: row.id, revision: row.revision, action, quote });
        return (
          <article key={row.id} className="wk-entry">
            <h3>
              {row.title} ·{" "}
              {row.closed
                ? "Closed"
                : row.review
                  ? "Review required"
                  : "Within limit"}
            </h3>
            <p>
              {row.side === "buy" ? "Ceiling" : "Floor"} {amount(row.limit)} ·
              Latest {amount(row.quotes.at(-1)!.value)}
              {row.review ? " · Outside limit by " + amount(row.excess) : ""}
            </p>
            {row.source && (
              <p>
                Source ·{" "}
                {messages.data?.find((m) => m.id === row.source)?.subject ||
                  row.source}
              </p>
            )}
            <details>
              <summary>Quote history</summary>
              {row.quotes.map(({ value, at }, i) => (
                <p key={i}>
                  {date(at)} · {amount(value)}
                </p>
              ))}
            </details>
            <fieldset className="wk-tools" disabled={edit.isPending}>
              {!row.closed && row.quotes.length < 50 && (
                <form
                  className="wk-tools"
                  key={row.revision}
                  onSubmit={(event) => {
                    event.preventDefault();
                    amend(
                      "quote",
                      minor(new FormData(event.currentTarget).get("quote")),
                    );
                  }}
                >
                  <Price name="quote" label="Revised offer" />
                  <button className="btn">Record price</button>
                </form>
              )}
              {row.closed ? (
                <button
                  className="btn"
                  onClick={() => {
                    if (window.confirm("Delete this negotiation history?"))
                      amend("delete");
                  }}
                >
                  Delete history
                </button>
              ) : (
                <button className="btn" onClick={() => amend("close")}>
                  Close tracking
                </button>
              )}
            </fieldset>
          </article>
        );
      })}
    </section>
  );
}

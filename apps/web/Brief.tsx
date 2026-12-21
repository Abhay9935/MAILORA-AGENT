import { useMutation } from "@tanstack/react-query";
import { api, useData, refresh } from "./shared";
import type { Brief } from "../api/briefing";
export default function BriefPanel({
  configure = false,
}: {
  configure?: boolean;
}) {
  const info = useData<{
    schedule: { time: string; zone: string; enabled: boolean };
    latest: Brief | null;
  }>("/brief");
  const save = useMutation({
    mutationFn: (body: unknown) => api("/brief", body),
    onSuccess: () => refresh(),
  });
  const now = useMutation({ mutationFn: () => api<Brief>("/brief/now") });
  if (info.error) return <p role="alert">{info.error.message}</p>;
  if (!info.data) return <p>Loading briefing…</p>;
  const { schedule, latest } = info.data;
  const b = now.data || latest;
  if (configure)
    return (
      <form
        className="home card"
        onSubmit={(e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          save.mutate({
            time: values.get("time"),
            zone: values.get("zone"),
            enabled: values.has("enabled"),
          });
        }}
      >
        <h2>Daily briefing</h2>
        <label>
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={schedule.enabled}
          />
          Prepare a daily snapshot in Command Center
        </label>
        <div className="row">
          <input
            aria-label="Briefing time"
            type="time"
            name="time"
            required
            defaultValue={schedule.time}
          />
          <select
            aria-label="Briefing time zone"
            name="zone"
            defaultValue={schedule.zone}
          >
            {[
              ...new Set([
                schedule.zone,
                ...Intl.supportedValuesOf("timeZone"),
              ]),
            ].map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
          <button className="btn" disabled={save.isPending}>
            Save briefing
          </button>
        </div>
        <p>
          Prepared by the next available cron run. The latest snapshot stays
          until replaced or erased. No external notifications.
        </p>
        {save.error && <p role="alert">{save.error.message}</p>}
        {save.isSuccess && <p role="status">Briefing settings saved.</p>}
      </form>
    );
  return (
    <section className="card">
      <div className="row">
        <h2>Executive briefing</h2>
        <button
          className="btn"
          disabled={now.isPending}
          onClick={() => now.mutate()}
        >
          Generate now
        </button>
        <a href="#Settings">
          {schedule.enabled
            ? schedule.time + " · " + schedule.zone
            : "Schedule"}
        </a>
      </div>
      {now.error && <p role="alert">{now.error.message}</p>}
      {b && (
        <>
          <small>
            {now.data ? "On demand" : "Latest scheduled snapshot"} ·{" "}
            {new Date(b.at).toLocaleString(undefined, { timeZone: b.zone })} ·{" "}
            {b.zone} · up to 200 recent items and events
          </small>
          <p>
            Today · {b.counts.processed} inbox decisions · {b.counts.automatic}{" "}
            automatic tasks
          </p>
          <p>
            {b.counts.tasks} open tasks · {b.counts.decisions} pending reviews ·{" "}
            {b.counts.opportunities} opportunities · {b.counts.commitments}{" "}
            potential commitments · {b.counts.overdue} overdue ·{" "}
            {b.counts.failures} failures or uncertain deliveries
          </p>
          {b.top.map((x, i) => (
            <a
              key={i}
              href={
                x.source
                  ? "#Smart%20Inbox?message=" + encodeURIComponent(x.source)
                  : x.kind === "workflow"
                    ? "#Workflows"
                    : "#Tasks"
              }
            >
              {x.title}
              {x.due ? " · " + new Date(x.due).toLocaleDateString() : ""}
            </a>
          ))}
        </>
      )}
    </section>
  );
}

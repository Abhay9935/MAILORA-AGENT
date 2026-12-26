import { useMutation } from "@tanstack/react-query";
import { api, useData, refreshPaths } from "./shared";
export default function Briefing() {
  const { data, error } = useData("/briefing");
  const save = useMutation({
    mutationFn: (schedule: null | { zone: string; time: string }) =>
      api("/briefing", { schedule }),
    onSuccess: async () => {
      await refreshPaths("/briefing");
    },
  });
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return null;
  const { latest, schedule } = data;
  return (
    <section className="card">
      <h2>Scheduled briefing</h2>
      {latest && (
        <>
          <p>
            {latest.day} · {latest.unread} unread inbox messages among 30 recent
            messages
          </p>
          {latest.subjects.map((s: string, i: number) => (
            <p key={i}>
              <a
                href={
                  latest.sources?.[i]
                    ? "#Smart%20Inbox?message=" +
                      encodeURIComponent(latest.sources[i])
                    : "#Smart%20Inbox"
                }
              >
                {s || "Untitled"}
              </a>
            </p>
          ))}
          <h3>Overdue or due within 24 hours</h3>
          {latest.tasks.length ? (
            latest.tasks.map((s: string, i: number) => (
              <p key={i}>
                <a
                  href={
                    latest.taskIds?.[i]
                      ? "#Tasks?item=" + encodeURIComponent(latest.taskIds[i])
                      : "#Tasks"
                  }
                >
                  {s}
                </a>
              </p>
            ))
          ) : (
            <p>No deadlines in recent tasks.</p>
          )}
        </>
      )}
      <details>
        <summary>
          {schedule
            ? "Daily at " + schedule.time + " · " + schedule.zone
            : "Set a daily briefing"}
        </summary>
        <p>
          Saved here on the first background run after this time. No email is
          sent.
        </p>
        <form
          key={JSON.stringify(schedule)}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save.mutate({
              time: String(f.get("time")),
              zone: String(f.get("zone")),
            });
          }}
        >
          <label>
            Time{" "}
            <input
              type="time"
              name="time"
              required
              defaultValue={schedule?.time || "09:00"}
            />
          </label>
          <label>
            Time zone{" "}
            <select
              name="zone"
              defaultValue={
                schedule?.zone ||
                Intl.DateTimeFormat().resolvedOptions().timeZone
              }
            >
              {[
                ...new Set([
                  "UTC",
                  Intl.DateTimeFormat().resolvedOptions().timeZone,
                  ...Intl.supportedValuesOf("timeZone"),
                ]),
              ].map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </label>
          <button className="btn" disabled={save.isPending}>
            Save briefing
          </button>
          {schedule && (
            <button
              className="btn"
              type="button"
              onClick={() => save.mutate(null)}
            >
              Stop and clear
            </button>
          )}
        </form>
        {save.error && <p role="alert">{save.error.message}</p>}
      </details>
    </section>
  );
}

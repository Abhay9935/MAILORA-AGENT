import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Bell, BellOff } from "lucide-react";
import type { ModesResponse, Profile } from "../api/modes";
import { api, refreshPaths, useData } from "./shared";

function Editor({ data }: { data: ModesResponse }) {
  const [p, set] = useState(() =>
    data.profiles.find((m) => m.name === data.active)!,
  );
  const save = useMutation({
    mutationFn: (profile: Profile) => api("/modes", profile),
    onSuccess: async () => {
      await refreshPaths("/modes", "/engine");
    },
  });
  function change(partial: Partial<Profile>) {
    save.reset();
    set({ ...p, ...partial });
  }
  return (
    <section className="card">
      <h2>Personal mode</h2>
      <p>
        Active mode · {data.active}. Customize dashboard reminders independently
        of agent permissions and scheduled deliveries.
      </p>
      <form
        className="grid gap-4 mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(p);
        }}
      >
        <fieldset disabled={save.isPending} className="grid gap-4 min-w-0">
          <label className="grid gap-1">
            Mode
            <select
              value={p.name}
              onChange={(e) =>
                change(data.profiles.find((m) => m.name === e.target.value)!)
              }
            >
              {data.profiles.map((m) => (
                <option key={m.name}>{m.name}</option>
              ))}
            </select>
          </label>
          {p.name === "Do Not Disturb" ? (
            <p>Hide all priority reminders until you switch modes.</p>
          ) : (
            <>
              <label className="grid gap-1">
                Priority keywords, separated by commas
                <input
                  maxLength={250}
                  value={p.keywords}
                  onChange={(e) => change({ keywords: e.target.value })}
                />
              </label>
              <label className="grid gap-1">
                Include overdue tasks and tasks due within this many hours (0
                for keywords only)
                <input
                  type="number"
                  min={0}
                  max={168}
                  required
                  value={Number.isNaN(p.hours) ? "" : p.hours}
                  onChange={(e) => change({ hours: e.target.valueAsNumber })}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={p.quiet}
                  onChange={(e) => change({ quiet: e.target.checked })}
                />
                Mute priority reminders during quiet hours
              </label>
              {p.quiet && (
                <>
                  <div className="row flex-wrap">
                    <label className="grid gap-1">
                      Start
                      <input
                        type="time"
                        required
                        value={p.start}
                        onChange={(e) => change({ start: e.target.value })}
                      />
                    </label>
                    <label className="grid gap-1">
                      End
                      <input
                        type="time"
                        required
                        value={p.end}
                        onChange={(e) => change({ end: e.target.value })}
                      />
                    </label>
                  </div>
                  <label className="grid gap-1">
                    Quiet hours time zone
                    <select
                      value={p.zone}
                      onChange={(e) => change({ zone: e.target.value })}
                    >
                      {[
                        ...new Set([
                          "Asia/Kolkata",
                          "UTC",
                          p.zone,
                          ...Intl.supportedValuesOf("timeZone"),
                        ]),
                      ].map((zone) => (
                        <option key={zone}>{zone}</option>
                      ))}
                    </select>
                  </label>
                  {p.start === p.end && (
                    <p>Equal times mute reminders all day.</p>
                  )}
                </>
              )}
            </>
          )}
          <div>
            <button className="btn primary">
              {save.isPending ? "Saving…" : "Save and activate"}
            </button>
          </div>
        </fieldset>
        {save.error && <p role="alert">{save.error.message}</p>}
        {save.isSuccess && <p role="status">{p.name} preferences saved.</p>}
      </form>
    </section>
  );
}

export default function Modes({ page }: { page: string }) {
  const modes = useData<ModesResponse>("/modes");
  if (modes.error) return <p role="alert">{modes.error.message}</p>;
  if (!modes.data) return <p role="status">Loading priority reminders…</p>;
  if (page === "Settings") return <Editor data={modes.data} />;
  const { active, quiet, alerts } = modes.data;
  return (
    <section className="card">
      <div className="row flex-wrap">
        {quiet ? <BellOff size={17} /> : <Bell size={17} />}
        <h2>Priority reminders</h2>
        <a className="ml-auto" href="#Settings">
          {active} mode
        </a>
      </div>
      <div aria-live="polite">
        {quiet ? (
          <p>Priority reminders muted.</p>
        ) : alerts.length ? (
          <ul>
            {alerts.map((a) => (
              <li key={a.id} className="row justify-between flex-wrap mt-3">
                <a
                  className="break-words"
                  href={"#Tasks?item=" + encodeURIComponent(a.id)}
                >
                  {a.title}
                </a>
                {a.due && (
                  <time
                    className="reminder-time"
                    dateTime={new Date(a.due).toISOString()}
                  >
                    {new Date(a.due).toLocaleString()}
                  </time>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>No matching priority tasks.</p>
        )}
      </div>
    </section>
  );
}

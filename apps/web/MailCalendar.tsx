import { downloadCalendar } from "./integrations/calendarExport";
import { useMemo, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { api, useData, refresh } from "./shared";
import { day, Panel, utcTime, localTime } from "./MailUtils";
import "./MailCalendar.css";

type Meeting = {
  id?: string;
  series?: string;
  frequency?: string;
  count?: number;
  zone?: string;
  title: string;
  start: string;
  end: string;
  description?: string;
  guests?: string[];
};
const zones = Intl.supportedValuesOf("timeZone");
export function Calendar() {
  const [zone, setZone] = useState(
    () => localStorage.getItem("mailos.zone") || "Asia/Kolkata",
  );
  const today = localTime(Date.now(), zone).slice(0, 10);
  const [date, setDate] = useState(today);
  const [exportError, failExport] = useState(false);
  const [view, setView] = useState("Week");
  const [editing, setEditing] = useState<Meeting>();
  const cursor = new Date(date);
  const startDay =
    view === "Day"
      ? cursor.getTime()
      : view === "Week"
        ? +cursor - ((cursor.getUTCDay() + 6) % 7) * day
        : Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1);
  const endDay =
    view === "Day"
      ? startDay + day
      : view === "Week"
        ? startDay + 7 * day
        : Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1);
  const iso = (stamp: number) => new Date(stamp).toISOString().slice(0, 10);
  const midnight = (stamp: number) => utcTime(iso(stamp) + "T00:00", zone);
  const path =
    "/google/calendar?" +
    new URLSearchParams({ start: midnight(startDay), end: midnight(endDay) });
  const { data, error, isFetching } = useData<Meeting[]>(path);
  // Convert each event once per range, including those spanning multiple days.
  const eventsByDay = useMemo(() => {
    const clock = (value: string) =>
      value.length === 10 ? value : localTime(Date.parse(value), zone);
    const days = new Map<string, Meeting[]>();
    for (let stamp = startDay; stamp < endDay; stamp += day)
      days.set(iso(stamp), []);
    for (const meeting of data || []) {
      const start = clock(meeting.start);
      const end = clock(meeting.end);
      const local = { ...meeting, start, end };
      const first = Math.max(startDay, Date.parse(start.slice(0, 10)));
      for (
        let stamp = first;
        stamp < endDay && iso(stamp) + "T00:00" < end;
        stamp += day
      ) {
        days.get(iso(stamp))?.push(local);
      }
    }
    return days;
  }, [startDay, endDay, zone, data]);
  const period = new Intl.DateTimeFormat(undefined, {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: view === "Month" ? undefined : "numeric",
  }).formatRange(new Date(startDay), new Date(endDay - day));
  function add(stamp: number) {
    setEditing({
      start: iso(stamp) + "T09:00",
      end: iso(stamp) + "T09:30",
      title: "",
    });
  }
  return (
    <section className="mx card mx-calendar">
      <div className="mx-row mx-calendar-tools">
        <button
          aria-label="Previous"
          onClick={() => setDate(iso(startDay - day))}
        >
          <ChevronLeft />
        </button>
        <input
          type="date"
          aria-label="Date"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
        <button aria-label="Next" onClick={() => setDate(iso(endDay))}>
          <ChevronRight />
        </button>
        <button className="mx-today-button" onClick={() => setDate(today)}>
          Today
        </button>
        <select
          aria-label="View"
          value={view}
          onChange={(e) => setView(e.target.value)}
        >
          {["Day", "Week", "Month"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select
          aria-label="Time zone"
          value={zone}
          onChange={(e) => {
            setZone(e.target.value);
            localStorage.setItem("mailos.zone", e.target.value);
          }}
        >
          {[...new Set([zone, "Asia/Kolkata", "UTC", ...zones])].map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
        <button className="btn primary" onClick={() => add(+cursor)}>
          <Plus />
          New event
        </button>
      </div>
      <div className="mx-calendar-range">
        <h2 aria-live="polite">{period}</h2>
        {data && !error && !isFetching && (
          <p>
            {data.length === 0
              ? "No events scheduled"
              : data.length === 1
                ? "1 event loaded"
                : data.length + " events loaded"}
          </p>
        )}
      </div>
      {data?.length && !error && !isFetching ? (
        <div className="row mx-calendar-export">
          <button
            className="btn"
            onClick={() => {
              try {
                downloadCalendar(data);
                failExport(false);
              } catch {
                failExport(true);
              }
            }}
          >
            Export {data.length} {data.length === 1 ? "event" : "events"} (.ics)
          </button>
          <small>
            Loaded events only. Titles and dates are saved on this device. No
            guest list or invitations.
          </small>
          {exportError && (
            <p role="alert">
              Could not export these events. Check the dates and try again.
            </p>
          )}
        </div>
      ) : null}
      {error && <p role="alert">{error.message}</p>}
      {isFetching && <p role="status">Updating calendar…</p>}
      {data && (
        <div
          className={"mx-grid mx-" + view}
          style={
            {
              "--start-column": ((new Date(startDay).getUTCDay() + 6) % 7) + 1,
            } as CSSProperties
          }
        >
          {Array.from(eventsByDay, ([key, events]) => {
            const stamp = Date.parse(key);
            return (
              <div key={key} className={today === key ? "mx-today" : ""}>
                <button
                  className="mx-day-label"
                  aria-current={today === key ? "date" : undefined}
                  onClick={() => add(stamp)}
                  title="Schedule event"
                >
                  <span className="sr-only">Schedule event on </span>
                  {new Date(stamp).toLocaleDateString(undefined, {
                    timeZone: "UTC",
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}
                  <Plus />
                </button>
                {events.map((m) => (
                  <button
                    className="mx-event"
                    key={m.id}
                    disabled={m.start.length === 10}
                    onClick={() => setEditing({ ...m, zone })}
                  >
                    <small>
                      {m.start.length === 10
                        ? "All day"
                        : (m.start.slice(0, 10) < key
                            ? "Continues"
                            : m.start.slice(11)) +
                          " – " +
                          (m.end.slice(0, 10) > key
                            ? "next day"
                            : m.end.slice(11))}
                    </small>
                    {m.title || "Untitled event"}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      )}
      {editing && (
        <EventEditor
          key={editing.id || "new"}
          meeting={editing}
          loadSeries={(master) =>
            setEditing({
              ...master,
              start: localTime(Date.parse(master.start), master.zone || zone),
              end: localTime(Date.parse(master.end), master.zone || zone),
            })
          }
          zone={editing.zone || zone}
          close={() => setEditing(undefined)}
        />
      )}
    </section>
  );
}
function EventEditor({
  meeting,
  loadSeries,
  zone,
  close,
}: {
  meeting: Meeting;
  loadSeries: (master: Meeting) => void;
  zone: string;
  close: () => void;
}) {
  const [frequency, repeat] = useState(meeting.frequency || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Panel
      title={meeting.id ? "Edit event" : "Create event"}
      close={() => !busy && close()}
    >
      {meeting.series && (
        <p>
          Editing this occurrence only.{" "}
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                loadSeries(
                  await api(
                    "/google/calendar/series?id=" +
                      encodeURIComponent(meeting.series!),
                  ),
                );
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Edit entire series
          </button>
        </p>
      )}
      {meeting.frequency && (
        <p>
          Editing the entire series, starting at its first event. Individual
          exceptions may change.
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setError("");
          const fields = new FormData(e.currentTarget);
          const text = (name: string) => String(fields.get(name) || "");
          setBusy(true);
          try {
            const start = utcTime(text("start"), zone),
              end = utcTime(text("end"), zone);
            if (end <= start)
              throw Error("Choose an end time after the start.");
            const guests = text("guests")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
            const count = frequency ? Number(text("count")) : 1;
            const conflicts: string[] = [];
            for (let n = 0; n < count; n++) {
              const move = (value: string) =>
                utcTime(
                  new Date(
                    Date.parse(value + "Z") +
                      n * day * (frequency === "WEEKLY" ? 7 : 1),
                  )
                    .toISOString()
                    .slice(0, 16),
                  zone,
                );
              const from = move(text("start")),
                to = move(text("end"));
              const others = await api<Meeting[]>(
                "/google/calendar?" +
                  new URLSearchParams({ start: from, end: to }),
              );
              if (
                others.some(
                  (m) =>
                    m.id !== meeting.id &&
                    (!meeting.frequency || m.series !== meeting.id),
                )
              )
                conflicts.push(localTime(Date.parse(from), zone));
            }
            const affected = [
              ...new Set([...guests, ...(meeting.guests || [])]),
            ];
            if (
              !confirm(
                [
                  conflicts.length
                    ? "Overlapping events at " +
                      conflicts.join(", ") +
                      ". Continue anyway?"
                    : "No overlap found on your primary calendar.",
                  (meeting.id ? "Update " : "Create ") +
                    count +
                    " event(s) from " +
                    text("start") +
                    " to " +
                    text("end") +
                    " in " +
                    zone +
                    "?",
                  affected.length
                    ? "Google may notify " + affected.join(", ")
                    : "",
                ].join("\n"),
              )
            )
              return;
            await api("/google/calendar", {
              id: meeting.id,
              repeat: frequency ? { frequency, count, zone } : undefined,
              title: text("title"),
              description: text("description"),
              start,
              end,
              guests,
            });
            refresh();
            close();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Title
          <input
            disabled={busy}
            name="title"
            defaultValue={meeting.title}
            required
          />
        </label>
        <small>{zone}</small>
        {(!meeting.id || meeting.frequency) && (
          <label>
            Repeat
            <select
              disabled={busy}
              value={frequency}
              onChange={(e) => repeat(e.target.value)}
            >
              {!meeting.id && <option value="">Once</option>}
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
            </select>
          </label>
        )}
        {frequency && (
          <label>
            Total events
            <input
              disabled={busy}
              name="count"
              type="number"
              required
              min="2"
              max="12"
              defaultValue={meeting.count || 2}
            />
          </label>
        )}
        <div className="mx-row">
          <label>
            Starts
            <input
              disabled={busy}
              type="datetime-local"
              name="start"
              defaultValue={meeting.start}
              required
            />
          </label>
          <label>
            Ends
            <input
              disabled={busy}
              type="datetime-local"
              name="end"
              defaultValue={meeting.end}
              required
            />
          </label>
        </div>
        <label>
          Guest emails
          <input
            disabled={busy}
            type="email"
            multiple
            name="guests"
            defaultValue={meeting.guests?.join(", ")}
          />
        </label>
        <label>
          Agenda
          <textarea
            disabled={busy}
            name="description"
            rows={5}
            defaultValue={meeting.description}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? "Checking calendar…" : "Save to Google Calendar"}
        </button>
      </form>
    </Panel>
  );
}

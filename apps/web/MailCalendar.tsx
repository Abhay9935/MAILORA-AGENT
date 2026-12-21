import { preference, remember } from "./deviceStorage";
import type { Availability } from "../api/googleSlots";
import { alternatives, type Slot } from "./MailSlots";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { api, useData, refresh } from "./shared";
import { day, Panel, utcTime, localTime } from "./MailUtils";

type Meeting = {
  id?: string;
  title: string;
  start: string;
  end: string;
  description?: string;
  guests?: string[];
  busy?: boolean;
};
const zones = Intl.supportedValuesOf("timeZone");
export function Calendar() {
  const [zone, setZone] = useState(
    () => preference("mailos.zone") || "Asia/Kolkata",
  );
  const today = localTime(Date.now(), zone).slice(0, 10);
  const [date, setDate] = useState(today);
  const [hours, setHours] = useState(false);
  const availability = useData<Availability>("/google/availability");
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
  const clock = (time: string) =>
    time.length === 10 ? time : localTime(Date.parse(time), zone);
  function add(stamp: number) {
    setEditing({
      start: iso(stamp) + "T09:00",
      end: iso(stamp) + "T09:30",
      title: "",
    });
  }
  return (
    <section className="mx card">
      <div className="mx-row">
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
        <button onClick={() => setDate(today)}>Today</button>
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
            remember("mailos.zone", e.target.value);
          }}
        >
          {[...new Set([zone, "Asia/Kolkata", "UTC", ...zones])].map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
        <button
          className="btn"
          onClick={() => setHours(true)}
          disabled={!availability.data}
        >
          Working hours
        </button>
        <button className="btn primary" onClick={() => add(+cursor)}>
          <Plus />
          New event
        </button>
      </div>
      {availability.error && <p role="alert">{availability.error.message}</p>}
      {hours && availability.data && (
        <Hours
          current={availability.data}
          close={() => setHours(false)}
          zone={zone}
        />
      )}
      {error && <p role="alert">{error.message}</p>}
      {isFetching && <p>Updating calendar…</p>}
      {data && (
        <div className={"mx-grid mx-" + view}>
          {Array.from({ length: (endDay - startDay) / day }, (_, index) => {
            const stamp = startDay + index * day;
            const key = iso(stamp);
            const events = data.filter(
              (m) =>
                clock(m.start) < iso(stamp + day) &&
                clock(m.end) > key + "T00:00",
            );
            return (
              <div key={key} className={today === key ? "mx-today" : ""}>
                <button onClick={() => add(stamp)} title="Schedule event">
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
                    onClick={() =>
                      setEditing({
                        ...m,
                        start: clock(m.start),
                        end: clock(m.end),
                      })
                    }
                  >
                    <small>
                      {m.start.length === 10
                        ? "All day"
                        : clock(m.start).slice(11) +
                          " – " +
                          clock(m.end).slice(11)}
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
          meeting={editing}
          zone={zone}
          close={() => setEditing(undefined)}
        />
      )}
    </section>
  );
}
function EventEditor({
  meeting,
  zone,
  close,
}: {
  meeting: Meeting;
  zone: string;
  close: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [window, setWindow] = useState<Slot>({
    start: meeting.start,
    end: meeting.end,
  });
  const [slots, setSlots] = useState<Slot[]>();
  async function suggest() {
    setError("");
    setSlots(undefined);
    setBusy(true);
    try {
      const date = window.start.slice(0, 10);
      const duration =
        (Date.parse(utcTime(window.end, zone)) -
          Date.parse(utcTime(window.start, zone))) /
        60000;
      if (!(duration > 0 && duration < 1440))
        throw Error("Choose a duration between one minute and one day.");
      const start = utcTime(date + "T00:00", zone);
      const end = utcTime(
        new Date(Date.parse(date) + 7 * day).toISOString().slice(0, 10) +
          "T00:00",
        zone,
      );
      const [hours, events] = await Promise.all([
        api<Availability>("/google/availability"),
        api<Meeting[]>(
          "/google/calendar?" + new URLSearchParams({ start, end }),
        ),
      ]);
      setSlots(
        alternatives(
          date,
          zone,
          duration,
          hours,
          events.filter((m) => !meeting.id || m.id !== meeting.id),
        ),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel
      title={meeting.id ? "Edit event" : "Create event"}
      close={() => !busy && close()}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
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
            const others = await api<Meeting[]>(
              "/google/calendar?" + new URLSearchParams({ start, end }),
            );
            if (
              others.some((m) => m.busy !== false && m.id !== meeting.id) &&
              !confirm("Another event overlaps this time. Schedule anyway?")
            )
              return;
            if (
              (guests.length || meeting.guests?.length) &&
              !confirm(
                "Send invitations, updates or cancellations to " +
                  [...new Set([...guests, ...(meeting.guests || [])])].join(
                    ", ",
                  ) +
                  "?",
              )
            )
              return;
            await api("/google/calendar", {
              id: meeting.id,
              title: text("title"),
              description: text("description"),
              start,
              end,
              guests,
              reminder:
                text("reminder") === ""
                  ? undefined
                  : text("reminder") === "none"
                    ? null
                    : Number(text("reminder")),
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
          <input name="title" defaultValue={meeting.title} required />
        </label>
        <small>{zone}</small>
        <div className="mx-row">
          <label>
            Starts
            <input
              type="datetime-local"
              name="start"
              value={window.start}
              disabled={busy}
              onChange={(e) => {
                setWindow({ ...window, start: e.target.value });
                setSlots(undefined);
              }}
              required
            />
          </label>
          <label>
            Ends
            <input
              type="datetime-local"
              name="end"
              value={window.end}
              disabled={busy}
              onChange={(e) => {
                setWindow({ ...window, end: e.target.value });
                setSlots(undefined);
              }}
              required
            />
          </label>
        </div>
        <button
          type="button"
          className="btn"
          disabled={busy || !window.start || !window.end}
          onClick={suggest}
        >
          Find times this week
        </button>
        {slots && (
          <div>
            <p role="status">
              {slots.length
                ? "Available on your primary calendar over the next seven days from the selected date. Guests may be busy."
                : "No free times during your working hours. Try a later date or a shorter meeting."}
            </p>
            <div className="mx-row">
              {slots.map((slot) => (
                <button
                  key={slot.start}
                  disabled={busy}
                  type="button"
                  className="btn"
                  onClick={() => {
                    setWindow(slot);
                    setSlots(undefined);
                  }}
                >
                  {slot.start.slice(5).replace("T", " ")} – {slot.end.slice(11)}
                </button>
              ))}
            </div>
          </div>
        )}
        <label>
          Reminder
          <select name="reminder" defaultValue="">
            <option value="">
              {meeting.id ? "Keep reminders" : "Calendar default"}
            </option>
            <option value="none">No reminder</option>
            {[5, 10, 15, 30, 60, 1440].map((m) => (
              <option key={m} value={m}>
                {m === 1440 ? "1 day" : m + " min"} before
              </option>
            ))}
          </select>
        </label>
        <label>
          Guest emails
          <input
            type="email"
            multiple
            name="guests"
            defaultValue={meeting.guests?.join(", ")}
          />
        </label>
        <label>
          Agenda
          <textarea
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
function Hours({
  current,
  close,
  zone,
}: {
  current: Availability;
  close: () => void;
  zone: string;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Panel title="Working hours" close={() => !busy && close()}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const days = form.getAll("day").map(Number);
          const start = String(form.get("start")),
            end = String(form.get("end"));
          if (!days.length || end <= start) {
            setError("Select at least one day and choose a later end time.");
            return;
          }
          setBusy(true);
          try {
            await api("/google/availability", { days, start, end });
            refresh();
            close();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>
          MailOS uses these hours in the selected time zone ({zone}) to suggest
          available times. Your Google Calendar settings are unchanged.
        </p>
        <fieldset>
          <legend>Working days</legend>
          <div className="mx-row">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
              (day, index) => (
                <label key={day} style={{ minWidth: 40 }}>
                  <input
                    type="checkbox"
                    name="day"
                    value={index}
                    defaultChecked={current.days.includes(index)}
                  />
                  {day}
                </label>
              ),
            )}
          </div>
        </fieldset>
        <div className="mx-row">
          <label>
            From
            <input
              type="time"
              name="start"
              defaultValue={current.start}
              required
            />
          </label>
          <label>
            To
            <input type="time" name="end" defaultValue={current.end} required />
          </label>
        </div>
        {error && <p role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>
          Save working hours
        </button>
      </form>
    </Panel>
  );
}

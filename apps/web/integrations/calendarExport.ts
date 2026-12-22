type Entry = { id?: string; title: string; start: string; end: string };
const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");
function fold(s: string) {
  const encoder = new TextEncoder();
  let bytes = 0,
    out = "";
  for (const ch of s) {
    const n = encoder.encode(ch).length;
    if (bytes + n > 75) {
      out += "\r\n ";
      bytes = 1;
    }
    bytes += n;
    out += ch;
  }
  return out;
}
function escapeField(s: string) {
  return s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/[\\;,]/g, "\\$&");
}
export function calendarFile(events: Entry[], now = new Date()) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Mailora//Calendar Export//EN",
  ];
  for (const event of events) {
    const allDay = /^\d{4}-\d{2}-\d{2}$/.test(event.start);
    if (
      !(Date.parse(event.start) < Date.parse(event.end)) ||
      allDay !== /^\d{4}-\d{2}-\d{2}$/.test(event.end)
    )
      throw Error();
    const date = (s: string) =>
      allDay
        ? ";VALUE=DATE:" + s.replaceAll("-", "")
        : ":" + stamp(new Date(s));
    lines.push(
      "BEGIN:VEVENT",
      "UID:" +
        escapeField(event.id || crypto.randomUUID()) +
        "@mailora.invalid",
      "DTSTAMP:" + stamp(now),
      "DTSTART" + date(event.start),
      "DTEND" + date(event.end),
      "SUMMARY:" + escapeField(event.title || "Untitled"),
      "END:VEVENT",
    );
  }
  return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
}
export function downloadCalendar(entries: Entry[]) {
  const url = URL.createObjectURL(
    new Blob([calendarFile(entries)], { type: "text/calendar;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.download = "mailora.ics";
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

import { day, localTime, utcTime } from "./MailUtils";
import type { Availability } from "../api/googleSlots";

export type Slot = { start: string; end: string };
type Window = Slot & { busy?: boolean; id?: string };

function elapsed(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}
// Offer up to three choices per day. Work in wall time, validating every
// result against UTC so a daylight saving transition never changes duration.
export function alternatives(
  date: string,
  zone: string,
  minutes: number,
  schedule: Availability,
  events: Window[],
  now = Date.now(),
) {
  const windows = events
    .filter((item) => item.busy !== false)
    .map((item) => {
      const time = (text: string) =>
        text.length === 10
          ? Date.parse(utcTime(text + "T00:00", zone))
          : Date.parse(text);
      return { start: time(item.start), end: time(item.end) };
    });
  const slots: Slot[] = [];
  for (let index = 0; index < 7 && slots.length < 9; index++) {
    const stamp = Date.parse(date) + index * day;
    if (!schedule.days.includes(new Date(stamp).getUTCDay())) continue;
    let count = 0;
    for (
      let time = elapsed(schedule.start);
      time + minutes <= elapsed(schedule.end) && count < 3 && slots.length < 9;
      time += 15
    ) {
      const start = new Date(stamp + time * 60000).toISOString().slice(0, 16);
      const end = new Date(stamp + (time + minutes) * 60000)
        .toISOString()
        .slice(0, 16);
      let a: number;
      try {
        a = Date.parse(utcTime(start, zone));
      } catch {
        continue;
      }
      const b = a + minutes * 60000;
      if (
        a < now ||
        localTime(b, zone) !== end ||
        windows.some((w) => a < w.end && b > w.start)
      )
        continue;
      slots.push({ start, end });
      count++;
      time += Math.max(0, minutes - 15);
    }
  }
  return slots;
}

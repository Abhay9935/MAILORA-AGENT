import { list, get, type Env } from "./shared";
import { report, localClock } from "./briefing";
import type { Item } from "./enginePolicy";
import type { Journey } from "./journeysPolicy";
export async function answerQuestion(env: Env, text: string, now = Date.now()) {
  const q = text
    .toLowerCase()
    .replace(/[?.!]+$/, "")
    .trim();
  if (
    !/^(what|show|list|which|who|give|summarize|brief|daily|today|pending|overdue|my)\b/.test(
      q,
    )
  )
    return;
  const sources: { id: string; subject: string }[] = [];
  const cite = (id: string | undefined, subject: string) => {
    if (!id) return "";
    sources.push({ id, subject });
    return " [" + sources.length + "]";
  };
  if (/\b(briefing|brief me|daily digest)\b/.test(q)) {
    const zone = (await get(env, "settings", "brief"))?.zone || "Asia/Kolkata";
    const b = await report(env, zone, now),
      c = b.counts;
    return {
      answer: [
        b.day + " · " + zone,
        c.processed +
          " recent inbox decisions today. " +
          c.tasks +
          " open tasks, " +
          c.decisions +
          " pending decisions, " +
          c.overdue +
          " overdue and " +
          c.failures +
          " failed or uncertain jobs.",
        ...b.top.map((x) => x.title + cite(x.source, x.title)),
      ].join("\n"),
      sources,
    };
  }
  if (
    /\b(not responded|not replied|awaiting (replies|a reply)|unanswered|follow-ups?)\b/.test(
      q,
    )
  ) {
    const entries = (await list<Journey>(env, "journeys", 50)).filter((j) =>
      ["waiting", "authorized", "review", "paused", "dispatching"].includes(
        j.state,
      ),
    );
    return {
      answer: [
        "Open reply monitors · " + entries.length,
        ...entries
          .slice(0, 10)
          .map(
            (j) =>
              j.to +
              " · " +
              j.state +
              " · " +
              j.objective.slice(0, 100) +
              cite(j.source, j.subject),
          ),
      ].join("\n"),
      sources,
    };
  }
  const match =
    /\b(commitments?|opportunities|internships?|pending decisions|attention|tasks?|deadlines?|overdue)\b/.exec(
      q,
    );
  if (!match) return;
  const field = match[0];
  const zone = (await get(env, "settings", "brief"))?.zone || "Asia/Kolkata";
  const today = localClock(now, zone).day;
  const day = q.includes("tomorrow")
    ? new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10)
    : q.includes("today") && /due|deadline/.test(q)
      ? today
      : null;
  const items = (await list<Item>(env, "items", 200))
    .filter((i) => {
      if (i.state !== "review" && i.state !== "active") return false;
      if (day && (!i.due || localClock(i.due, zone).day !== day)) return false;
      if (field.startsWith("commitment"))
        return i.risk === "commitment" || i.kind === "commitment";
      if (field.startsWith("internship")) return /internship/i.test(i.title);
      if (field === "opportunities") return i.kind === "opportunity";
      if (field.startsWith("task")) return i.kind === "task";
      if (field === "overdue") return i.due && i.due < now;
      if (field.startsWith("deadline")) return i.due;
      return i.state === "review";
    })
    .sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
  return {
    answer: [
      "Recent workspace items · " +
        items.length +
        " matching " +
        field +
        (day ? " on " + day : "") +
        " · " +
        zone,
      ...items
        .slice(0, 10)
        .map(
          (i) =>
            i.title +
            " · " +
            (i.state === "review" ? "unconfirmed" : i.state) +
            (i.due ? " · " + localClock(i.due, zone).day : "") +
            cite(i.source, i.title),
        ),
    ].join("\n"),
    sources,
  };
}

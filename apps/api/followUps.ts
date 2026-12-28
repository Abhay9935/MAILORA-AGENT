import { type Env, open, seal } from "./shared";
import type { Item } from "./enginePolicy";

export type ThreadEntry = {
  id: string;
  labels: string[];
  date: number;
  threadId: string;
  autoSubmitted?: string;
};
export function incoming(m: ThreadEntry) {
  return (
    Array.isArray(m.labels) &&
    // RFC 3834: the "no" token is explicit human send; a known automatic
    // response must not close a task waiting for a real reply.
    (!m.autoSubmitted?.trim() ||
      m.autoSubmitted.split(";")[0].trim().toLowerCase() === "no") &&
    !m.labels.some((l) => ["SENT", "DRAFT", "TRASH", "SPAM"].includes(l))
  );
}

// One countdown per Gmail thread. The newest tracked send replaces the previous one.
export async function reminderStatements(
  env: Env,
  thread: string,
  source: string,
  subject: string,
  days: number,
  now: number,
) {
  const id = "waiting-" + thread,
    due = now + days * 86400000;
  const item: Item = {
    id,
    source,
    replyThread: thread,
    kind: "task",
    state: "active",
    created: now,
    due,
    title: "Follow up: " + (subject || "No subject"),
    detail:
      "Waiting for a reply. Mailora will check this thread before reminding you.",
  };
  return [
    env.DB.prepare(
      "INSERT OR REPLACE INTO records(bucket,id,value,at) VALUES('items',?,?,?)",
    ).bind(id, await seal(env, "items", id, item), now),
    env.DB.prepare(
      "INSERT OR REPLACE INTO records(bucket,id,value,at) VALUES('timers',?,?,?)",
    ).bind(id, await seal(env, "timers", id, id), due),
  ];
}

// Never close an edited, replaced or manually approved task using a stale version.
export async function closeAnswered(env: Env, entries: ThreadEntry[]) {
  const incomingOnly = entries.filter((m) => m.threadId && incoming(m));
  const ids = [...new Set(incomingOnly.map((m) => "waiting-" + m.threadId))];
  if (!ids.length) return;
  const rows = await env.DB.prepare(
    "SELECT id,value FROM records WHERE bucket='items' AND id IN (" +
      ids.map(() => "?").join(",") +
      ")",
  )
    .bind(...ids)
    .all<{ id: string; value: string }>();
  const updates: D1PreparedStatement[] = [];
  for (const row of rows.results) {
    const item = await open<Item>(env, "items", row.id, row.value);
    if (
      !item.replyThread ||
      !["active", "snoozed", "review"].includes(item.state)
    )
      continue;
    const answer = incomingOnly.find(
      (m) =>
        m.threadId === item.replyThread &&
        m.id !== item.source &&
        m.date >= item.created,
    );
    if (!answer) continue;
    const value = await seal(env, "items", item.id, {
      ...item,
      state: "completed",
      detail: "Reply received in Gmail.",
      source: answer.id,
    });
    updates.push(
      env.DB.prepare(
        "UPDATE records SET value=?,at=? WHERE bucket='items' AND id=? AND value=?",
      ).bind(value, Date.now(), item.id, row.value),
      env.DB.prepare(
        "DELETE FROM records WHERE bucket='timers' AND id=? AND EXISTS(SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
      ).bind(item.id, item.id, value),
    );
  }
  if (updates.length) await env.DB.batch(updates);
}

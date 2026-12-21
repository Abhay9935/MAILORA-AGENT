export type Timing = { threadId: string; date: number; labels: string[] };
// A reply consumes the entire pending burst. Later sends in that thread are not counted again.
export function responseTimes(rows: Timing[]) {
  const pending = new Map<string, number>();
  let total = 0,
    replies = 0,
    received = 0;
  for (const m of [...rows].sort((a, b) => a.date - b.date)) {
    if (
      !m.threadId ||
      !Number.isFinite(m.date) ||
      m.labels.some((l) => ["DRAFT", "SPAM", "TRASH"].includes(l))
    )
      continue;
    if (m.labels.includes("SENT")) {
      const first = pending.get(m.threadId);
      if (first !== undefined) {
        total += m.date - first;
        replies++;
        pending.delete(m.threadId);
      }
    } else {
      received++;
      if (!pending.has(m.threadId)) pending.set(m.threadId, m.date);
    }
  }
  return {
    received,
    replies,
    meanMinutes: replies ? Math.round(total / 60000 / replies) : null,
  };
}

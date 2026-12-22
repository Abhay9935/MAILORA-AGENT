export const views = ["All", "Unread", "Starred", "Files", "Requests"];
export function requests(body) {
  return String(body || "")
    .split(/^\s*(?:on .{1,400} wrote:|-+original message-+)/im)[0]
    .split(/\n|(?<=[.!?])\s+/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        !line.startsWith(">") &&
        /\b(please|can you|could you|due|deadline|action required)\b|\?$/.test(
          line.toLowerCase(),
        ),
    )
    .slice(0, 3);
}
export function inbox(messages, query, view, oldest) {
  const match = query.trim().toLowerCase();
  return messages
    .filter((m) => {
      if (view === "Requests" && !requests(m.body).length) return false;
      if (view === "Unread" && m.unread !== true) return false;
      if (view === "Starred" && m.starred !== true) return false;
      if (view === "Files" && !(m.fileCount > 0)) return false;
      return [m.from, m.subject, m.body]
        .join(" ")
        .toLowerCase()
        .includes(match);
    })
    .sort((a, b) => (oldest ? a.date - b.date : b.date - a.date));
}
export function webMessage(id) {
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
    ? "https://mailora-agent.pages.dev/#Smart%20Inbox?message=" +
        encodeURIComponent(id)
    : null;
}

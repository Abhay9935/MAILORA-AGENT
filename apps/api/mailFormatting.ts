// Message input is always text. Only these fixed tags can reach a rich MIME part.
// Inline marks cannot span lines or contain another mark of the same type.
type Tag = "strong" | "em" | "code" | "s";
type Run = { text: string; tag?: Tag };
export function formatting(source: string): Run[] {
  const runs: Run[] = [];
  const marks =
    /\*\*([^*\r\n]+)\*\*|_([^_\r\n]+)_|`([^`\r\n]+)`|~~([^~\r\n]+)~~/g;
  let pos = 0;
  for (const match of source.matchAll(marks)) {
    if (match.index > pos) runs.push({ text: source.slice(pos, match.index) });
    const [, bold, italic, code, strike] = match;
    runs.push({
      text: bold ?? italic ?? code ?? strike,
      tag: bold ? "strong" : italic ? "em" : code ? "code" : "s",
    });
    pos = match.index + match[0].length;
  }
  if (pos < source.length) runs.push({ text: source.slice(pos) });
  return runs;
}
export function alternatives(source: string) {
  const runs = formatting(source);
  return {
    plain: runs.map((r) => r.text).join(""),
    html: runs
      .map(({ text, tag }) => {
        const safe = text
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replace(/\r\n?|\n/g, "<br>");
        return tag ? "<" + tag + ">" + safe + "</" + tag + ">" : safe;
      })
      .join(""),
  };
}

// Display the browser's canonical destination, never a sender-chosen link
// label alone. Only public-style absolute HTTPS destinations qualify.
export function mailLink(raw: string): string | undefined {
  if (
    raw.length > 2048 ||
    !/^https:\/\/[^/]/i.test(raw) ||
    /[\s\p{Cc}\p{Cf}\\<>"']/u.test(raw)
  )
    return;
  try {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      !url.hostname.includes(".") ||
      /^[0-9.]+$/.test(url.hostname) ||
      url.hostname.endsWith(".localhost")
    )
      return;
    return url.href;
  } catch {
    return;
  }
}

// Fold only quoted runs so inline replies between them remain visible.
export function mailSections(body: string) {
  const rows = body.replace(/\r\n?/g, "\n").split("\n");
  const groups: { quoted: boolean; lines: string[] }[] = [];
  let original = false;
  rows.forEach((line, index) => {
    if (/^\s*-{2,}\s*original message\s*-{2,}\s*$/i.test(line)) original = true;
    const quoted =
      original ||
      /^\s*>/.test(line) ||
      (/^On .{1,400} wrote:\s*$/i.test(line) &&
        /^\s*>/.test(rows[index + 1] ?? ""));
    if (groups.at(-1)?.quoted !== quoted) groups.push({ quoted, lines: [] });
    groups.at(-1)!.lines.push(line);
  });
  // Fall back to visible text for adversarial alternating lines.
  return groups.length > 100 ? [{ quoted: false, lines: rows }] : groups;
}

// A repeated RFC Message-ID from the same sender is a review hint. Headers
// are untrusted and must never cause deletion, suppression or merging.
export function possibleDuplicates(
  messages: { id: string; from: string; messageId?: string }[],
) {
  const seen = new Map<string, string>();
  const duplicates = new Set<string>();
  for (const m of messages) {
    if (!m.from || !m.messageId || !/^<[^\s<>@]+@[^\s<>@]+>$/.test(m.messageId))
      continue;
    const key = JSON.stringify([m.from.trim().toLowerCase(), m.messageId]);
    const first = seen.get(key);
    if (first && first !== m.id) {
      duplicates.add(first);
      duplicates.add(m.id);
    } else seen.set(key, m.id);
  }
  return duplicates;
}

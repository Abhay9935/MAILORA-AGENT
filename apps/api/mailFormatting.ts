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

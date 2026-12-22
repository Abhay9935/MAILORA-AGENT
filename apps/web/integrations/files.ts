import Papa from "papaparse";

export const formats = {
  GitHub: "JSON array of issues, pull requests or repositories",
  Slack: "JSON message file from one channel and day",
  Notion: "Markdown page or CSV database",
  Telegram: "JSON export of a single chat",
  Outlook: "CSV with a Subject column or an ICS calendar",
  Zoom: "CSV with a Topic or Meeting Topic column",
  WhatsApp: "Plain text chat exported without media",
};
export type Service = keyof typeof formats;
export const maxBytes = 2 * 1024 * 1024;
const clean = (s: unknown) =>
  typeof s === "string"
    ? s
        .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g, " ")
        .trim()
        .slice(0, 500)
    : "";
export function readRows(name: Service, filename: string, raw: string) {
  const ext = filename.toLowerCase().split(".").pop();
  const rows: string[] = [];
  function add(text: unknown, by?: unknown) {
    const value = clean(text),
      prefix = clean(by);
    if (value && rows.length < 500)
      rows.push((prefix ? prefix.slice(0, 70) + " · " : "") + value);
  }
  if (raw.length > maxBytes || raw.includes("\0")) throw Error();
  if (name === "WhatsApp" && ext === "txt") {
    // Android and iOS exports use different date separators.
    for (const line of raw.split(/\r?\n/)) {
      const match = line
        .replace(/[\u200e\u200f]/g, "")
        .match(
          /^\[?\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}.{0,32}?(?:\]\s*|\s+-\s+)([^:]{1,100}):\s*(.+)$/,
        );
      if (match) add(match[2], match[1]);
      else if (line.trim() && rows.length && !/^\[?\d{1,4}[/.-]/.test(line))
        rows[rows.length - 1] = clean(rows.at(-1) + " " + line);
      if (rows.length === 500) break;
    }
  } else if (name === "Notion" && ext === "md") {
    for (const line of raw.split(/\r?\n/)) {
      add(line.replace(/^[-#* ]+/, ""));
      if (rows.length === 500) break;
    }
  } else if (name === "Outlook" && ext === "ics") {
    for (const line of raw.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
      if (/^SUMMARY(?:;[^:]*)?:/i.test(line))
        add(line.slice(line.indexOf(":") + 1).replaceAll("\\,", ","));
      if (rows.length === 500) break;
    }
  } else if (ext === "csv" && ["Zoom", "Outlook", "Notion"].includes(name)) {
    const parsed = Papa.parse<string[]>(raw, {
      skipEmptyLines: true,
      preview: 501,
      delimitersToGuess: [",", ";", "\t"],
    });
    if (parsed.errors.some((e) => e.type === "Quotes")) throw Error();
    const [header, ...data] = parsed.data;
    const labels =
      name === "Zoom"
        ? ["topic", "meeting topic"]
        : name === "Outlook"
          ? ["subject"]
          : ["name", "title"];
    let index = header.findIndex((v) =>
      labels.includes(v.trim().toLowerCase()),
    );
    if (index < 0 && name === "Notion") index = 0;
    if (index >= 0) for (const row of data) add(row[index]);
  } else if (ext === "json" && ["Telegram", "Slack", "GitHub"].includes(name)) {
    const data = JSON.parse(raw);
    const list =
      name === "Telegram"
        ? data?.messages
        : Array.isArray(data)
          ? data
          : data?.items;
    if (!Array.isArray(list)) throw Error();
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      if (name === "Telegram") {
        if (item.type === "message")
          add(
            Array.isArray(item.text)
              ? item.text
                  .map((t: unknown) =>
                    typeof t === "string"
                      ? t
                      : (t as { text?: string })?.text || "",
                  )
                  .join("")
              : item.text,
            item.from,
          );
      } else if (name === "Slack") add(item.text, item.username || item.user);
      else
        add(
          item.title || item.full_name || item.name,
          typeof item.number === "number" ? "#" + item.number : "",
        );
      if (rows.length === 500) break;
    }
  }
  if (!rows.length) throw Error();
  return rows;
}

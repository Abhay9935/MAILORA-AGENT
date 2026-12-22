import type { EngineSnapshot } from "../../api/enginePolicy";
export function dayKey(ms: number) {
  const date = new Date(ms);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export function report(source: EngineSnapshot, start: string, end: string) {
  function included(ms: number) {
    const day = dayKey(ms);
    return (!start || day >= start) && (!end || day <= end);
  }
  return {
    items: source.items.filter((row) => included(row.created)),
    activity: source.activity.filter((row) => included(row.at)),
    stats: start || end ? {} : source.stats,
  };
}
export function csv(data: EngineSnapshot) {
  const rows = [
    ["Local date", "Type", "Agent or item", "Action", "Outcome"],
    ...data.activity.map((e) => [
      dayKey(e.at),
      "Event",
      e.agent,
      e.action,
      e.result,
    ]),
    ...data.items.map((i) => [
      dayKey(i.created),
      "Record",
      i.kind,
      "Created",
      i.state,
    ]),
  ];
  return rows
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            (/^[\s]*[=+@-]/.test(v) ? "'" : "") +
            v.replace(/[\r\n\t]/g, " ").replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
}

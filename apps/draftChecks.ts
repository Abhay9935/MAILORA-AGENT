import {
  asks,
  lines,
  injection,
  money,
  dateSignal,
  type Source,
} from "./decision";
import { currentText } from "./inboxAnswers";
import { wrapReply, type ReplyStyle } from "./replyStyle";
export type ToneProfile = Pick<ReplyStyle, "greeting" | "tone" | "closing"> & {
  email: string;
};
export const placeholder =
  /\[[^\]\n]{1,120}\]|\{\{[^}]+\}\}|\b(TODO|TBD|INSERT HERE)\b/i;
export function reviewWarnings(
  body: string,
  source: string,
  files: number,
  extra: string[],
) {
  const warnings: string[] = [];
  if (placeholder.test(body))
    warnings.push(
      "Unfinished placeholder. Replace it or explicitly confirm sending it as written.",
    );
  if (!files && /attach(ed|ment|ing)|enclosed/i.test(body))
    warnings.push("An attachment is mentioned but no file is attached.");
  if (extra.length)
    warnings.push("Outside this loaded conversation · " + extra.join(", "));
  for (const [re, label] of [
    [money, "Amount"],
    [dateSignal, "Date or time"],
  ] as const) {
    const known = new Set(
      Array.from(source.matchAll(new RegExp(re, "ig")), (m) => m[0]),
    );
    if (
      source &&
      Array.from(body.matchAll(new RegExp(re, "ig"))).some(
        (m) => !known.has(m[0]),
      )
    )
      warnings.push(
        label + " differs from the latest message. Check the original.",
      );
  }
  return warnings;
}
export function plan(thread: Source[], target: Source) {
  const incoming = thread.filter(
    (m) => !m.labels.includes("SENT") && m.from === target.from,
  );
  const last = incoming.at(-1) || target;
  const history = thread.flatMap((m) =>
    lines(m)
      .filter((x) =>
        x.tags.some((k) =>
          [
            "Promise",
            "Decision",
            "Question",
            "Request",
            "Amount",
            "Date",
          ].includes(k),
        ),
      )
      .map((x) => ({ ...x, m })),
  );
  return {
    last,
    questions: asks(last),
    history,
    unsafe: thread.some((m) => injection.test(m.body + " " + m.subject)),
  };
}
export function safeDraft(
  info: ReturnType<typeof plan>,
  style: ReplyStyle,
  sender: string,
  variant = 0,
) {
  const body = currentText(info.last.body);
  const hindi = /[\u0900-\u097f]/.test(body),
    mixed = /\b(kal|aaj|bhej\w*|karo|hai|kya)\b/i.test(body);
  const opening = hindi
    ? "आपके संदेश के लिए धन्यवाद।"
    : mixed
      ? "Aapke message ke liye dhanyavaad."
      : style.tone === "Brief"
        ? "Thank you."
        : style.tone === "Formal"
          ? "Thank you for your message."
          : variant === 1
            ? "Thank you for getting in touch."
            : "Thanks for your message.";
  const gaps = info.questions.map((q, i) => {
    const type = q.tags.includes("Date")
      ? "confirm date"
      : q.tags.includes("Amount")
        ? "confirm amount"
        : "add answer";
    const lead =
      style.tone === "Brief" || hindi || mixed
        ? ""
        : q.tags.includes("Amount")
          ? "Regarding the amount, "
          : q.tags.includes("Date")
            ? "Regarding the timing, "
            : /approv/i.test(q.quote)
              ? "On approval, "
              : /meeting|schedule|availability/i.test(q.quote)
                ? "For the meeting, "
                : /attach|file|document/i.test(q.quote)
                  ? "Regarding the document, "
                  : "";
    return (
      lead +
      "[" +
      (hindi ? "उत्तर" : mixed ? "jawab" : type) +
      " " +
      (i + 1) +
      "]"
    );
  });
  if (!gaps.length)
    gaps.push(hindi ? "[उत्तर]" : mixed ? "[jawab]" : "[add response]");
  const context = info.history.filter((x) => x.m.id !== info.last.id);
  const reference =
    info.unsafe || mixed || hindi || style.tone === "Brief"
      ? ""
      : context.some((x) => x.tags.includes("Decision"))
        ? "Could you confirm whether the earlier decision still applies?"
        : context.some((x) => x.tags.includes("Promise"))
          ? "Has anything changed since our earlier exchange?"
          : "";
  return wrapReply(
    [opening, ...gaps, reference].filter(Boolean).join("\n\n"),
    {
      ...style,
      greeting: style.greeting || (hindi ? "नमस्ते" : mixed ? "Namaste" : ""),
      closing: style.closing || (hindi ? "सादर" : mixed ? "Dhanyavaad" : ""),
    },
    sender,
  );
}

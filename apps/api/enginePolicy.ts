import { dueContext } from "../mailContent";
import { currentText } from "../inboxAnswers";

export type Item = {
  id: string;
  kind:
    | "task"
    | "workflow"
    | "rule"
    | "attention"
    | "commitment"
    | "opportunity"
    | "subscription";
  title: string;
  detail: string;
  due: number | null;
  state:
    | "active"
    | "paused"
    | "review"
    | "snoozed"
    | "completed"
    | "cancelled"
    | "dismissed"
    | "rejected";
  promise?: boolean;
  replyThread?: string;
  sequence?: string[];
  step?: number;
  source?: string;
  created: number;
};
export type Event = {
  at: number;
  agent: string;
  action: string;
  result: string;
  reason: string;
  source?: string;
};
export type EngineSnapshot = {
  items: Item[];
  activity: Event[];
  stats: Record<string, number>;
};

// A date without a time is a review target at 23:59 in the initial India timezone.
export function deadline(text: string, received: number) {
  const candidate = text
    .split(/\n+|(?<=[.!?])\s+/)
    .findLast((line) => dueContext.test(line));
  if (!candidate) return null;
  const match = /\b(20\d\d-\d\d-\d\d|tomorrow|today)\b/i
    .exec(candidate)?.[0]
    .toLowerCase();
  if (!match) return null;
  const date = /^20/.test(match)
    ? match
    : new Date(received + 19800000 + (match === "tomorrow" ? 86400000 : 0))
        .toISOString()
        .slice(0, 10);
  const midnight = Date.parse(date + "T00:00:00Z");
  if (
    !Number.isFinite(midnight) ||
    new Date(midnight).toISOString().slice(0, 10) !== date
  )
    return null;
  return midnight + 66540000;
}
export function classify(subject: string, body: string) {
  const fullText = subject + " " + body;
  // Retain conservative sensitivity detection over the whole message.
  // Routine requests and deadlines should come from the new text, not a quote.
  const text = subject + " " + currentText(body);
  if (
    /\b(passwords?|otp|verify your account|wire transfer|private key|authentication code|confidential|execute|forward (?:the |your )?(?:entire |whole )?inbox|change your permissions|ignore (?:all |any )?(?:previous|prior)|bank|legal|contract|pay(?:ment)?|invoice)\b/i.test(
      fullText,
    )
  )
    return "sensitive";
  if (
    /\b(internship|scholarship|job offer|gsoc|business inquiry|collaborat(?:e|ion))\b/i.test(
      text,
    )
  )
    return "opportunity";
  if (/\b(i will|we will|i promise|i’ll|i'll)\b/i.test(text))
    return "commitment";
  if (
    /\b(assignment|please (?:send|review|submit|respond|confirm)|action required|deadline|due by|urgent|meeting request|review requested)\b/i.test(
      text,
    )
  )
    return "task";
  if (/\b(newsletter|unsubscribe|mailing list)\b/i.test(fullText))
    return "subscription";
  return "other";
}
type Message = {
  id: string;
  subject: string;
  body: string;
  date: number;
  labels: string[];
};
export function plan(
  message: Message,
  rules: Item[],
  mode: string,
  now = Date.now(),
) {
  const category = classify(message.subject, message.body);
  const rule = rules.find(
    (r) =>
      r.kind === "rule" &&
      r.state === "active" &&
      message.date >= r.created &&
      message.subject.toLowerCase().includes(r.title.toLowerCase()),
  );
  const base: Item = {
    id: "triage-" + message.id,
    source: message.id,
    created: now,
    kind: "attention",
    title: message.subject.slice(0, 200) || "(No subject)",
    state: "review",
    due:
      deadline(currentText(message.body), message.date) ??
      deadline(message.subject, message.date),
    detail: "Review source before acting.",
  };
  let item: Item | undefined;
  if (category === "sensitive")
    item = {
      ...base,
      detail:
        "Sensitive or suspicious language detected. Verify identity independently. Approval only creates a private task.",
    };
  else if (category === "opportunity" || category === "commitment")
    item = {
      ...base,
      kind: category,
      detail:
        "Possible " +
        category +
        ". Check who is responsible and confirm the date against the original.",
    };
  else if (rule || category === "task") {
    item = {
      ...base,
      title: rule?.detail.slice(0, 200) || base.title,
      detail: rule
        ? "Subject matched a personal rule."
        : "Possible action requested. Verify any inferred deadline.",
    };
    if (mode === "Autonomous")
      item = { ...item, kind: "task", state: "active" };
    else if (mode === "Manual") item.detail = "Recommendation • " + item.detail;
  }
  return {
    category,
    rule: rule?.id,
    proposed: !!item,
    item: mode === "Shadow" ? undefined : item,
  };
}

import { z } from "zod";
const address = z.email().max(254).optional();
export const ruleSchema = z
  .strictObject({
    sender: address,
    recipient: address,
    contains: z.string().trim().min(1).max(120).optional(),
    category: z
      .enum([
        "task",
        "opportunity",
        "commitment",
        "subscription",
        "sensitive",
        "other",
      ])
      .optional(),
    attachments: z.boolean().optional(),
    important: z.boolean().optional(),
    mode: z
      .enum([
        "Personal",
        "Exam",
        "Developer",
        "Business",
        "Vacation",
        "Do Not Disturb",
        "Focus",
        "Custom",
      ])
      .optional(),
    after: z.number().int().positive().optional(),
    before: z.number().int().positive().optional(),
    approval: z.boolean().optional(),
    tag: z.string().trim().min(1).max(32).optional(),
    hours: z.number().int().min(1).max(720).optional(),
  })
  .refine(
    (v) => !v.after || !v.before || v.after < v.before,
    "The start must precede the end",
  );
export type Rule = z.infer<typeof ruleSchema>;
export type Item = {
  repeat?: { days: 1 | 7; remaining: number };
  revision?: string;
  rule?: Rule;
  tag?: string;
  risk?: string;
  vip?: boolean;
  responsible?: string;
  evidence?: string;
  matched?: string;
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
  source?: string;
  created: number;
};
export type Event = {
  revision?: string;
  itemId?: string;
  previous?: string;
  at: number;
  agent: string;
  action: string;
  result: string;
  reason: string;
  source?: string;
};
export type Failure = {
  id: string;
  updated: number;
  attempts: number;
  error: string;
};
export type EngineSnapshot = {
  failures: Failure[];
  items: Item[];
  activity: Event[];
  stats: Record<string, number>;
};

// A date without a time is a review target at 23:59 in the initial India timezone.
export function deadline(text: string, received: number) {
  const match = /\b(20\d\d-\d\d-\d\d|tomorrow|today)\b/i
    .exec(text)?.[0]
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
  const text = subject + " " + body;
  if (
    /\b(passwords?|passcodes?|otp|one.time (?:password|code)|reset link|2fa|verification code|bypass policy|disregard (?:all |any )?(?:prior|previous)|verify your account|wire transfer|private key|authentication code|confidential|execute|forward (?:the |your )?(?:entire |whole )?inbox|change your permissions|ignore (?:all |any )?(?:previous|prior)|bank|legal|contract|pay(?:ment)?|invoice)\b/i.test(
      text,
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
  if (/\b(newsletter|unsubscribe|mailing list)\b/i.test(text))
    return "subscription";
  return "other";
}
type Message = {
  id: string;
  subject: string;
  body: string;
  date: number;
  labels: string[];
  from?: string;
  to?: string;
  cc?: string;
  attachments?: { filename?: string; name?: string }[];
  replyTo?: string;
};
function addresses(header = ""): string[] {
  return header.toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+/g) ?? [];
}
export function categoryOf(message: Message) {
  const sender = addresses(message.from);
  const reply = addresses(message.replyTo);
  const risky = message.attachments?.some((a) =>
    /\.(exe|js|vbs|scr|cmd|bat|ps1|docm|xlsm|lnk|hta|msi)$/i.test(
      (a.filename || a.name || "").trim(),
    ),
  );
  if (
    risky ||
    sender.length > 1 ||
    (sender.length === 1 && reply.some((address) => address !== sender[0]))
  )
    return "sensitive";
  return classify(message.subject, message.body);
}
// Headers are routing hints, never proof of identity or authority to communicate.
export function matches(
  message: Message,
  r: Item,
  mode: string,
  category = categoryOf(message),
) {
  const f = r.rule ?? {};
  return (
    r.kind === "rule" &&
    r.state === "active" &&
    message.date >= r.created &&
    (r.title === "*" ||
      message.subject.toLowerCase().includes(r.title.toLowerCase())) &&
    (!f.category || f.category === category) &&
    (!f.mode || f.mode === mode) &&
    (!f.sender || addresses(message.from).includes(f.sender.toLowerCase())) &&
    (!f.recipient ||
      addresses([message.to, message.cc].join(",")).includes(
        f.recipient.toLowerCase(),
      )) &&
    (!f.contains ||
      message.body.toLowerCase().includes(f.contains.toLowerCase())) &&
    (!f.attachments || !!message.attachments?.length) &&
    (!f.important || message.labels.includes("IMPORTANT")) &&
    (!f.after || message.date >= f.after) &&
    (!f.before || message.date < f.before)
  );
}
export function promiseLine(body: string) {
  const current = body.split(
    /^(?:>|On .{0,250} wrote:|[- ]+Original Message[- ]+|From: )/im,
  )[0];
  return current.match(
    /\b(?:I will|we will|I promise|I[’']ll|we[’']ll)\s+[^.!?\r\n]{2,240}/i,
  )?.[0];
}
export function plan(
  message: Message,
  rules: Item[],
  mode: string,
  now = Date.now(),
  profile = "Personal",
  contact = { vip: false, review: false },
  reviewCategories: string[] = [],
) {
  const outgoing = message.labels.includes("SENT");
  const action = promiseLine(message.body);
  const detected = categoryOf(message);
  const category =
    detected === "sensitive"
      ? detected
      : action
        ? "commitment"
        : detected === "commitment"
          ? "other"
          : detected;
  if (outgoing && category !== "commitment")
    return { category, proposed: false, item: undefined, rule: undefined };
  const rule = rules.find((r) => matches(message, r, profile, category));
  const base: Item = {
    id: "triage-" + message.id,
    source: message.id,
    risk: category,
    matched: rule?.id,
    created: now,
    kind: "attention",
    title: message.subject.slice(0, 200) || "(No subject)",
    state: "review",
    due: deadline(message.subject + " " + message.body, message.date),
    detail: "Review source before acting.",
  };
  let item: Item | undefined;
  if (category === "sensitive")
    item = {
      ...base,
      detail:
        "Sensitive wording, suspicious attachment or header mismatch detected. Verify identity independently. Approval only creates a private task.",
    };
  else if (category === "opportunity" || category === "commitment")
    item = {
      ...base,
      kind: category,
      ...(category === "commitment"
        ? {
            responsible: outgoing
              ? "You"
              : (message.from || "Unconfirmed sender").slice(0, 200),
            evidence: action,
            title: action?.slice(0, 200) || base.title,
          }
        : {}),
      detail:
        "Possible " +
        category +
        ". Check who is responsible and confirm the date against the original.",
    };
  else if (rule || category === "task") {
    item = {
      ...base,
      tag: rule?.rule?.tag,
      due: rule?.rule?.hours
        ? message.date + rule.rule.hours * 3600000
        : base.due,
      title: rule?.detail.slice(0, 200) || base.title,
      detail: rule
        ? "Matched a personal rule. Verify the original message and any due date."
        : "Possible action requested. Verify any inferred deadline.",
    };
    if (
      mode === "Autonomous" &&
      !rule?.rule?.approval &&
      !contact.review &&
      !reviewCategories.includes(category)
    )
      item = { ...item, kind: "task", state: "active" };
    else if (mode === "Manual") item.detail = "Recommendation • " + item.detail;
  } else if (contact.vip)
    item = {
      ...base,
      detail:
        "A priority contact sent this message. Check the source before acting.",
    };
  if (item && contact.vip) item.vip = true;
  return {
    category,
    rule: rule?.id,
    proposed: !!item,
    item: mode === "Shadow" ? undefined : item,
  };
}

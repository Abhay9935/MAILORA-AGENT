export const templates = [
  "Hello, I’m following up on my previous email. Could you please let me know if there is an update? Thank you.",
  "Hello, one final follow-up on my earlier message. Please let me know if there is anything else you need from me. Thank you.",
] as const;
export const DAY = 86400000;
export type Journey = {
  id: string;
  run: string;
  version: number;
  objective: string;
  source: string;
  threadId: string;
  to: string;
  subject: string;
  anchor: string;
  created: number;
  due: number;
  deadline: number;
  days: number;
  limit: number;
  sent: number;
  attempts: number;
  state:
    | "waiting"
    | "review"
    | "authorized"
    | "dispatching"
    | "paused"
    | "answered"
    | "closed"
    | "escalated"
    | "cancelled";
  history: { at: number; event: string }[];
};
export function mailbox(raw: string) {
  const match = /^[^<>,;\r\n]*<([^<>\s,;]+)>$/.exec(raw.trim());
  const address = (match?.[1] || raw).trim().toLowerCase();
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(address) &&
    !/(?:no[._-]?reply|do[._-]?not[._-]?reply|notification|postmaster|mailer-daemon|newsletter|automated)/.test(
      address,
    )
    ? address
    : "";
}
export const terminal = ["closed", "cancelled", "answered", "escalated"];
export function change(
  j: Journey,
  state: Journey["state"],
  event: string,
  due = j.due,
): Journey {
  return {
    ...j,
    state,
    due,
    version: j.version + 1,
    history: [...j.history.slice(-39), { at: Date.now(), event }],
  };
}

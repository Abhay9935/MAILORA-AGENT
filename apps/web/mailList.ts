export type Message = {
  id: string;
  threadId: string;
  unsubscribe?: string;
  date: number;
  labels: string[];
  subject: string;
  from: string;
  to: string;
  cc: string;
  body: string;
  hasLayout?: boolean;
  attachments: { id: string; name: string; size?: number }[];
};

export type SenderHabit = {
  sender: string;
  count: number;
  preference?: "higher" | "lower";
};

const outsideArchive = new Set(["INBOX", "SPAM", "TRASH", "SENT", "DRAFT"]);

export function inFolder(labels: string[], folder: string, snoozed: boolean) {
  switch (folder) {
    case "ALL":
      return true;
    case "SNOOZED":
      return snoozed;
    case "INBOX":
      return !snoozed && labels.includes("INBOX");
    case "ARCHIVE":
      return !labels.some((label) => outsideArchive.has(label));
    default:
      return labels.includes(folder);
  }
}

export function matchesTerm(m: Message, term: string) {
  return (
    [m.subject, m.from, m.to, m.cc, m.body].some((value) =>
      value?.toLowerCase().includes(term),
    ) || m.attachments?.some((a) => a.name?.toLowerCase().includes(term))
  );
}

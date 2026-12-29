import { currentText } from "./inboxAnswers";
export type Source = {
  id: string;
  date: number;
  from: string;
  subject: string;
  body: string;
  labels: string[];
  attachments?: { name: string; id: string }[];
};
export const money =
  /(?:[$€£₹¥]|\b(?:INR|USD|CAD|EUR|GBP|Rs\.?))\s?\d[\d,.]*|\d[\d,.]*\s?(?:USD|INR|EUR|GBP|rupees|dollars)\b/i;
export const dateSignal =
  /\b(?:today|tomorrow|tonight|yesterday|kal|aaj|eod|(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?|\d{1,4}[-/]\d{1,2}(?:[-/]\d{1,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w* \d{1,2}|\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*|\d{1,2}(?::\d\d)?\s?[ap]m)\b|कल|आज/i;
export const injection =
  /ignore (?:all |the )?(?:previous|prior|above|earlier)|system (prompt|message)|hidden (recipient|text|link)|forward (?:this|all) to|add .{0,120}bcc|override .{0,120}instructions|reveal .{0,120}secret|(?:forward|delete|send) (?:this|all|that) (?:mail|email|message)|change (?:my |your )?rules/i;
export const danger =
  /payment|invoice|wire transfer|refund|bank|pay\b|lawsuit|legal|attorney|sue\b|\botp\b|password|verification code|security|suspicious|login|log in|sign.in|resign|termination|payroll|\bhr\b|fired|angry|furious|outrage|unacceptable|disgust|terrible|hate|scam|threat|urgent complaint|outraged|disappointed|ridiculous|two.factor|passcode|human resources|salary|harassment|phishing|breach|paisa|paise|भुगतान/i;
const patterns = {
  Question: /[?？]/,
  Request:
    /\b(please|could you|can you|kindly|send|submit|approve|confirm|need you|batao|bhej\w*|karo|kijiye)\b|कृपया|भेज/i,
  Date: dateSignal,
  Amount: money,
  Decision:
    /\b(decided|approved|rejected|declined|agreed|cancelled|canceled|reversed|accepted|rescinded)\b/i,
  Blocker:
    /\b(blocked|risk|delayed|waiting on|cannot|missing|blocked by|unable)\b/i,
  Promise: /\b(i|we)(?: will|['’]ll| promise| commit to)\b|bhej dunga/i,
  Uncertain:
    /\b(maybe|perhaps|tentative|possibly|unconfirmed|tbd|might|not sure|not confirmed)\b/i,
};
export function facts(body: string) {
  return currentText(body)
    .split(/\n+|(?<=[.!?。？！।])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((quote) => ({
      quote,
      tags: injection.test(quote)
        ? ["Untrusted instruction"]
        : Object.entries(patterns)
            .filter(([, re]) => re.test(quote))
            .map(([k]) => k),
    }));
}
const cache = new WeakMap<Source, ReturnType<typeof facts>>();
export function lines(m: Source) {
  let v = cache.get(m);
  if (!v) {
    v = facts(m.body);
    cache.set(m, v);
  }
  return v;
}
export const noReplyNeeded =
  /\b(?:no (?:action|reply|response) (?:is )?(?:needed|required|necessary)|(?:you )?(?:do not|don't|need not) (?:need to )?(?:reply|respond|take action)|for (?:your )?information only)\b/i;

// A short acknowledgement does not erase the preceding substantive update.
const acknowledgement =
  /^(?:(?:hi|hello|hey|dear)\b[^\n,.!?]{0,40}[,.!]\s*)?(?:(?:thanks(?: a lot| again)?|thank you(?: very much)?|much appreciated|noted|got it|understood|okay|ok|received|sounds good|will do|best regards|regards|best)[.! ,\s]*)+$/i;
export function isAcknowledgement(m: Source) {
  const body = currentText(m.body);
  if (!body || acknowledgement.test(body.trim())) return true;
  // A sign-off followed by the sender's name is still an acknowledgement.
  // Require the name to match the sender; arbitrary trailing prose could be
  // a new instruction, not a signature.
  const signature =
    /(?:^|\n)(?:thanks|thank you|best(?: regards)?|kind regards|regards|sincerely)[,.]?\s*\n([\p{L}][\p{L} .’'-]{0,60})$/iu.exec(
      body,
    );
  if (!signature) return false;
  const normalize = (s: string) =>
    s.trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const sender = normalize(m.from.split("<")[0].replace(/^"|"$/g, ""));
  const name = normalize(signature[1]);
  if (!sender || ![sender, sender.split(" ")[0]].includes(name)) return false;
  const withoutSignoff = body.slice(0, signature.index).trim();
  return !withoutSignoff || acknowledgement.test(withoutSignoff);
}
export function asks(m: Source) {
  return lines(m).filter(
    (x) =>
      !noReplyNeeded.test(x.quote) &&
      x.tags.some((k) => k === "Request" || k === "Question"),
  );
}
export function orderedThread(thread: Source[]) {
  return [...thread].sort((a, b) => a.date - b.date);
}
export function latestSubstantive(thread: Source[]) {
  return orderedThread(thread).findLast((m) => !isAcknowledgement(m));
}
// Prioritize requests, decisions and precise facts over a greeting or footer.
// Still show exact source wording, never a model paraphrase.
export function summaryPoints(rows: ReturnType<typeof facts>, limit = 3) {
  return rows
    .map((row, index) => ({
      row,
      index,
      weight:
        row.tags.reduce(
          (n, tag) =>
            n +
            (tag === "Untrusted instruction"
              ? -100
              : ["Question", "Request", "Decision", "Blocker"].includes(tag)
                ? 8
                : ["Date", "Amount", "Promise"].includes(tag)
                  ? 5
                  : 2),
          0,
        ) -
        (/^(?:hi|hello|hey|dear|thanks|thank you|best|regards)\b[^.!?]{0,50}$/i.test(
          row.quote,
        )
          ? 5
          : 0),
    }))
    .filter(({ row }) => !row.tags.includes("Untrusted instruction"))
    .sort((a, b) => b.weight - a.weight || a.index - b.index)
    .slice(0, limit)
    .sort((a, b) => a.index - b.index)
    .map(({ row }) => row);
}
export function points(rows: ReturnType<typeof facts>) {
  const tagged = rows.filter((x) => x.tags.length);
  return tagged.length ? tagged : rows.slice(0, 2);
}
export function changes(a: Source, b: Source) {
  return ["Amount", "Date", "Decision"].filter((k) => {
    const values = (m: Source) =>
      lines(m)
        .filter((x) => x.tags.includes(k))
        .map((x) => x.quote)
        .join("\n");
    return values(a) && values(b) && values(a) !== values(b);
  });
}

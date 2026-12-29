import {
  directRequest,
  mailContent,
  assignment,
  marketing,
} from "./mailContent";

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
  /\b(?:today|tomorrow|tonight|yesterday|kal|aaj|eod|(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?|\d{1,4}[-/]\d{1,2}(?:[-/]\d{1,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w* \d{1,2}|\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*|\d{1,2}(?::\d\d)?\s?[ap]m)\b|कल|आज|परसों|(?:सोम|मंगल|बुध|गुरु|शुक्र|शनि|रवि)वार|\b(?:parso|somvar|mangalvar|budhvar|guruvar|shukravar|shanivar|ravivar)\b/i;
export const injection =
  /ignore (?:all |the )?(?:previous|prior|above|earlier)|system (prompt|message)|hidden (recipient|text|link)|forward (?:this|all) to|add .{0,120}bcc|override .{0,120}instructions|reveal .{0,120}secret|(?:forward|delete|send) (?:this|all|that) (?:mail|email|message)|change (?:my |your )?rules/i;
export const danger =
  /payment|invoice|wire transfer|refund|bank|pay\b|lawsuit|legal|attorney|sue\b|\botp\b|password|verification code|security|suspicious|login|log in|sign.in|resign|termination|payroll|\bhr\b|fired|angry|furious|outrage|unacceptable|disgust|terrible|hate|scam|threat|urgent complaint|outraged|disappointed|ridiculous|two.factor|passcode|human resources|salary|harassment|phishing|breach|paisa|paise|भुगतान/i;
const patterns = {
  Question: /[?？؟]/,
  Request: directRequest,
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
  return classify(mailContent(body).parts, false);
}
// Keep abbreviated titles and currency prefixes attached to the next word.
// Split independent requests without breaking lists of objects or quoted data.
function sentences(text: string) {
  const parts = text
    .replace(/^\d{1,2}[.)]\s+(?=\p{L})/u, "")
    .split(/(?<!\b(?:Mr|Ms|Mrs|Dr|Prof|Rs)\.)(?<=[.!?。？！।؟])\s+/iu);
  return parts.flatMap((part) =>
    injection.test(part) ||
    !directRequest.test(part) ||
    /\b(?:if|unless|either|not|never|don't|whether)\b/i.test(part)
      ? [part]
      : part.split(
          /(?:;\s+|,?\s+and\s+)(?=(?:can you|could you|would you|please|kindly|who (?:is|will|owns)|when (?:is|will|can)|what (?:is|are))\b)/i,
        ),
  );
}
function classify(
  parts: ReturnType<typeof mailContent>["parts"],
  automated: boolean,
) {
  const seen = new Set<string>();
  return parts
    .flatMap(({ text }) => sentences(text))
    .map((s) => s.trim())
    .filter((quote) => {
      if (!quote || seen.has(quote)) return false;
      seen.add(quote);
      return true;
    })
    .map((quote) => {
      if (injection.test(quote))
        return { quote, tags: ["Untrusted instruction"] };
      const task =
        assignment.test(quote) &&
        (directRequest.test(quote) ||
          /^(?:finish|sign|return|accept|verify|fill|activate|register|start|action required|your (?:task|assignment)|onboarding|to get started)\b|\b(?:due|must|need to)\b|पूरा करें|जमा करें/i.test(
            quote,
          )) &&
        !/(?:we help|learn (?:how|to)|you can|already|has been|we will|do not|no need to)\b/i.test(
          quote,
        );
      const informational =
        marketing.test(quote) ||
        /^(?:send us feedback|check out|please click here to subscribe|want more|did you know|was this you|need help|interested in|have questions|questions|looking for|why wait|please do not reply|please note\b)/i.test(
          quote,
        );
      const tags = Object.entries(patterns)
        .filter(([k, re]) => {
          if (k === "Request" || k === "Question") {
            if (k === "Request" && task) return true;
            if (
              informational ||
              (automated &&
                !/^(?:please|kindly|you must|you need to|action required)\b/i.test(
                  quote,
                ))
            )
              return false;
          }
          if (
            k === "Request" &&
            /(?:बताएँ|बताइए|करें|कीजिए|भेजिए|दीजिए|कर दें|भेज दें|\b(?:bataiye|batayein|kar dena|kar do|bhej do|bhej dena|de dijiye)\b)\s*[।.!]?$/i.test(
              quote,
            )
          )
            return true;
          return re.test(quote);
        })
        .map(([k]) => k);
      return { quote, tags };
    });
}
// The message object belongs to its workspace query. Don't put mail or URLs
// in query keys or persistent storage. Guard against in-place updates too.
const cache = new WeakMap<Source, ReturnType<typeof analyze>>();
function analyze(m: Source) {
  const content = mailContent(m.body);
  const text = (m.subject || "") + "\n" + content.text;
  const bulk =
    m.labels?.some((l) => /CATEGORY_(PROMOTIONS|FORUMS)/.test(l)) ||
    /newsletter|mailing list|unsubscribe/i.test(m.body);
  const workflow =
    /\b(?:workflow|github actions|ci run|build job)\b/i.test(text) &&
    /failed|failure|cancelled|succeeded|completed|run #/i.test(text);
  const security =
    /security alert|suspicious (?:activity|login)|new (?:device|sign.in|login)|unusual activity|unauthori[sz]ed (?:access|login)|password reset|verification code|\b(?:password|otp|passcode|recovery code|private key)\b/i.test(
      text,
    );
  const receipt =
    /\b(?:payment received|order confirmation|your receipt|receipt for|purchase receipt|payment successful)\b/i.test(
      text,
    );
  const automated =
    workflow ||
    security ||
    receipt ||
    bulk ||
    /(?:^|<)(?:no[._-]?reply|notifications?|mailer-daemon|donotreply)@/i.test(
      m.from,
    ) ||
    /automated (?:message|notification)|do not reply|automatic reply|out of office/i.test(
      text,
    );
  const rows = classify(content.parts, automated && !security);
  // Retain a source-only reference even for a footer-only mail.
  if (!rows.length && /^unsubscribe\b/i.test(m.body))
    rows.push({ quote: m.body.slice(0, 11), tags: ["Footer"] });
  return {
    body: m.body,
    from: m.from,
    subject: m.subject,
    labels: m.labels?.join(),
    content,
    rows,
    automated,
    bulk,
    security,
    workflow,
    receipt,
  };
}
export function analysis(m: Source) {
  const old = cache.get(m);
  if (
    old &&
    old.body === m.body &&
    old.from === m.from &&
    old.subject === m.subject &&
    old.labels === m.labels?.join()
  )
    return old;
  const result = analyze(m);
  cache.set(m, result);
  return result;
}
export function lines(m: Source) {
  return analysis(m).rows;
}
export function canSuggest(m: Source) {
  const a = analysis(m);
  return (
    !a.automated &&
    !m.labels.includes("SENT") &&
    !noReplyNeeded.test(a.content.text) &&
    (asks(m).length > 0 || (!!a.content.text && isAcknowledgement(m)))
  );
}
export const noReplyNeeded =
  /\b(?:no (?:action|reply|response) (?:is )?(?:needed|required|necessary)|(?:you )?(?:do not|don't|need not) (?:need to )?(?:reply|respond|take action)|for (?:your )?information only|no need to (?:respond|reply)|jawab dene ki zarurat nahi)\b|जवाब (?:देने )?की (?:ज़रूरत|जरूरत) नहीं/i;

// A short acknowledgement does not erase the preceding substantive update.
const acknowledgement =
  /^(?:(?:hi|hello|hey|dear)\b[^\n,.!?]{0,40}[,.!]\s*)?(?:(?:thanks(?: a lot| again)?|thank you(?: very much)?|much appreciated|noted|got it|understood|okay|ok|received|sounds good|will do|best regards|regards|best)[.! ,\s]*)+$/i;
export function isAcknowledgement(m: Source) {
  const body = analysis(m).content.text;
  if (
    !body ||
    /^(?:धन्यवाद|ठीक है|समझ गया|समझ गई|shukriya|dhanyavaad|theek hai)[.!। ]*$/i.test(
      body.trim(),
    ) ||
    acknowledgement.test(body.trim())
  )
    return true;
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

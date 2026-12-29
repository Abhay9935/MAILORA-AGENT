import {
  asks,
  canSuggest,
  lines,
  injection,
  money,
  dateSignal,
  orderedThread,
  isAcknowledgement,
  noReplyNeeded,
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
        label + " differs from the selected source. Check the original.",
      );
  }
  return warnings;
}
export function plan(thread: Source[], target: Source) {
  // The edit action replies to the selected message. Keep its requests
  // aligned with that recipient, even when another message came later.
  const ordered = orderedThread(thread);
  const last = target;
  const newer = ordered.filter((m) => m.date > target.date);
  const history = ordered.flatMap((m) =>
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
    questions: canSuggest(last) ? asks(last) : [],
    newer,
    acknowledgement:
      isAcknowledgement(last) || noReplyNeeded.test(currentText(last.body)),
    history,
    unsafe: thread.some((m) => injection.test(m.body + " " + m.subject)),
  };
}
export function safeDraft(
  info: ReturnType<typeof plan>,
  style: ReplyStyle,
  sender: string,
  variant = 0,
  answers: readonly string[] = [],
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
  // Only select authored phrases. Never echo arbitrary sender text, dates,
  // amounts or commitments into an outgoing message.
  const language = hindi ? 1 : mixed ? 2 : 0;
  const gaps = (
    info.questions.length
      ? info.questions
      : [{ quote: body, tags: [] as string[] }]
  ).map(({ quote, tags }, i) => {
    // The user supplies the answer, not the email or local model. Leave
    // unanswered requests visibly incomplete instead of guessing.
    const answer = answers[i]?.trim();
    if (answer && info.questions.length) return answer;
    const topic = replyTopic(quote, tags);
    const [lead, detail] = responses[topic][language];
    const prefix = style.tone === "Brief" ? "" : lead;
    return (
      prefix +
      "[" +
      detail +
      (info.questions.length > 1 ? " " + (i + 1) : "") +
      "]" +
      (prefix ? (hindi ? "।" : ".") : "")
    );
  });
  return wrapReply(
    [opening, ...gaps].filter(Boolean).join("\n\n"),
    {
      ...style,
      greeting: style.greeting || (hindi ? "नमस्ते" : mixed ? "Namaste" : ""),
      closing: style.closing || (hindi ? "सादर" : mixed ? "Dhanyavaad" : ""),
    },
    sender,
  );
}

// English, Hindi and Hinglish use the same review boundaries.
const responses = {
  meeting: [
    ["For the meeting, my availability is ", "available times and time zone"],
    ["मीटिंग के लिए मेरा उपलब्ध समय है ", "दिन और समय"],
    ["Meeting ke liye mera available time hai ", "din aur samay"],
  ],
  file: [
    ["Regarding the requested document, ", "how and when you can share it"],
    ["दस्तावेज़ के बारे में ", "कब और कैसे साझा कर सकते हैं"],
    ["Document ke liye ", "kab aur kaise share kar sakte hain"],
  ],
  decision: [
    ["Regarding your request, ", "your decision and any conditions"],
    ["आपके अनुरोध पर ", "अपना निर्णय और शर्तें लिखें"],
    ["Aapki request par ", "apna decision aur conditions likhein"],
  ],
  amount: [
    ["Regarding the amount, ", "confirm or correct the figure"],
    ["राशि के बारे में ", "सही राशि की पुष्टि करें"],
    ["Amount ke baare mein ", "sahi amount confirm karein"],
  ],
  status: [
    ["The current status is ", "progress, blockers and next step"],
    ["अभी की स्थिति है ", "प्रगति और अगला कदम"],
    ["Abhi ka status hai ", "progress aur agla step"],
  ],
  feedback: [
    ["My feedback is ", "specific feedback and suggested changes"],
    ["मेरा सुझाव है ", "अपनी राय और बदलाव लिखें"],
    ["Mera suggestion hai ", "feedback aur changes likhein"],
  ],
  timing: [
    ["Regarding the timing, ", "confirm the date or propose an alternative"],
    ["समय के बारे में ", "तारीख या दूसरा समय सुझाएँ"],
    ["Timing ke liye ", "date ya doosra time batayein"],
  ],
  owner: [
    ["The point of contact is ", "name and role"],
    ["संपर्क के लिए ", "नाम और भूमिका"],
    ["Contact ke liye ", "naam aur role"],
  ],
  other: [
    ["", "your response"],
    ["", "अपना उत्तर लिखें"],
    ["", "apna jawab likhein"],
  ],
};
function replyTopic(text: string, tags: string[]): keyof typeof responses {
  if (injection.test(text)) return "other";
  if (/^who (?:owns|handles|is responsible|will lead)/i.test(text))
    return "owner";
  if (/\b(approve|approval|authori[sz]e|sign off)\b|मंज़?ूरी|स्वीकृति/i.test(text))
    return "decision";
  if (
    tags.includes("Amount") ||
    /\b(amount|price|cost|payment|fees?|budget)\b|राशि|भुगतान/i.test(text)
  )
    return "amount";
  if (
    /\b(meet(?:ing)?|schedule|reschedule|call|availability|available|interview|free slot|milna|milein)\b|मीटिंग|मिल सकते|बैठक|कॉल/i.test(
      text,
    )
  )
    return "meeting";
  if (/\b(status|progress|update|updates)\b|प्रगति|स्थिति|अपडेट/i.test(text))
    return "status";
  if (/\b(review|feedback|thoughts|opinion)\b|सुझाव|राय/i.test(text))
    return "feedback";
  if (
    /\b(attach(?:ment)?|files?|documents?|report|pdf|slides|proposal|resume|invoice)\b|दस्तावेज़?|फाइल|फ़ाइल|रिपोर्ट/i.test(
      text,
    )
  )
    return "file";
  if (tags.includes("Date") || /\b(when|deadline|kab)\b|कब|तारीख/i.test(text))
    return "timing";
  return "other";
}

// A ready-to-edit acknowledgement is an alternative, not an answer to the
// questions in the source. It makes no claim about availability, payment,
// completed work, attachments or promises.
export function acknowledgementDraft(
  style: ReplyStyle,
  sender: string,
  body: string,
) {
  const current = currentText(body);
  const hindi = /[\u0900-\u097f]/.test(current);
  const mixed = /\b(kal|aaj|bhej\w*|karo|hai|kya)\b/i.test(current);
  const text = hindi
    ? "आपका संदेश मिला, धन्यवाद।"
    : mixed
      ? "Aapka message mila, dhanyavaad."
      : style.tone === "Formal"
        ? "Thank you for your message. I acknowledge receipt."
        : "Thanks for your message.";
  return wrapReply(
    text,
    {
      ...style,
      greeting: style.greeting || (hindi ? "नमस्ते" : mixed ? "Namaste" : ""),
      closing: style.closing || (hindi ? "सादर" : mixed ? "Dhanyavaad" : ""),
    },
    sender,
  );
}

import {
  analysis,
  asks,
  canSuggest,
  dateSignal,
  injection,
  money,
  summaryPoints,
  type Source,
} from "./decision";
import { assignment, marketing, dueContext } from "./mailContent";

export type Detail = "Short" | "Normal" | "Detailed";
export type Format = "Bullets" | "Paragraph";
type Claim = { ref: number; text: string };
const action = (s: string) =>
  s.replace(/^(?:please|kindly)\s+(\p{L})/iu, (_, c: string) =>
    c.toUpperCase(),
  );
function concise(s: string) {
  const text = s
    .replace(/^(?:hi|hello|dear) [^,]{1,40},\s+/i, "")
    .replace(
      /^(?:just (?:a )?(?:quick )?reminder|quick update|action required)\s*[:—-]\s*/i,
      "",
    );
  if (
    text.length <= 200 ||
    (text.length <= 800 &&
      (dateSignal.test(text) ||
        money.test(text) ||
        /\b(?:unless|except|not|never|only if|however|but)\b/i.test(text)))
  )
    return text;
  // Don't crop a trailing deadline, exception or amount off a long request.
  return (
    text.slice(0, 96).replace(/\s+\S*$/, "") +
    " … " +
    text.slice(-96).replace(/^\S*\s+/, "")
  );
}
export function digest(m: Source, detail: Detail) {
  const a = analysis(m);
  const requests = a.security || m.labels.includes("SENT") ? [] : asks(m);
  const requested = new Set(requests);
  let rows = a.rows.filter(
    (r) =>
      !(
        a.security &&
        /password|passcode|\botp\b|verification code|recovery code|^\d{4,8}$|was this you|confirm your|click here|private key/i.test(
          r.quote,
        )
      ) &&
      !/^(?:view (?:the )?(?:run|job|logs)|start now|click here|learn more)[.!:]?$/i.test(
        r.quote,
      ) &&
      !r.tags.some((t) => t === "Untrusted instruction" || t === "Footer") &&
      (r.tags.length > 0 ||
        !/^(hi|dear|hello|regards|thanks|thank you|welcome)\b[^?]{0,45}[!,]?$/i.test(
          r.quote,
        )) &&
      (!marketing.test(r.quote) || requested.has(r)),
  );
  // Only supersede a plain deadline when the message explicitly revises
  // that same unqualified deadline. Preserve independent tasks and doubts.
  const revision = rows.findLastIndex(
    (r) =>
      /^(?:the )?(?:(?:new|revised|updated) deadline|deadline (?:was |has been )?(?:moved|changed|extended) to)\b/i.test(
        r.quote,
      ) &&
      dateSignal.test(r.quote) &&
      !r.tags.includes("Uncertain") &&
      !/[?]|\bor\b/i.test(r.quote),
  );
  if (revision > 0)
    rows = rows.filter(
      (r, i) =>
        i >= revision ||
        !/^(?:the )?(?:(?:new|revised|updated) )?deadline(?: is| was|:| moved to)\s+(?:today|tomorrow|\w+day)(?: at \d{1,2}(?::\d\d)?\s*[ap]m)?[.]?$/i.test(
          r.quote,
        ),
    );
  const included = new Set(rows);
  const tasks = requests.filter(
    (r) => assignment.test(r.quote) && included.has(r),
  );
  const due = rows.filter(
    (r) =>
      dateSignal.test(r.quote) &&
      !/\b(?:no deadline|no longer due|deadline (?:was |is )?(?:cancelled|removed|lifted)|not due|previously due|was due)\b/i.test(
        r.quote,
      ) &&
      (dueContext.test(r.quote) ||
        (requested.has(r) && /(?:\b(?:by|before|tak)\b|तक)/i.test(r.quote))),
  );
  const totals = new Set(
    rows
      .filter((r) =>
        /^(?:grand )?total(?: due| charged)?\s*(?:is|:)?\s*/i.test(r.quote),
      )
      .map((r) => r.quote.match(money)?.[0])
      .filter(Boolean),
  );
  const deadlines = due.filter((r) => /\bdeadline\b/i.test(r.quote));
  // Two dates for the same request need review. Separate tasks can
  // legitimately have different due dates.
  const timings = new Map<string, string>();
  const conflict =
    totals.size > 1 ||
    due.some((r) => {
      const key = /\bdeadline\b/i.test(r.quote)
        ? "deadline"
        : r.quote
            .toLowerCase()
            .replace(/\b(?:by|before|due)\b.*$/i, "")
            .trim();
      const date =
        r.quote.match(new RegExp(dateSignal, "ig"))?.join(" ").toLowerCase() ||
        "";
      const previous = timings.get(key);
      timings.set(key, date);
      return previous !== undefined && previous !== date;
    });
  const uncertain =
    conflict ||
    rows.some(
      (r) =>
        r.tags.includes("Uncertain") ||
        (/\b(?:or|either)\b/i.test(r.quote) &&
          (r.quote.match(new RegExp(dateSignal, "ig"))?.length ?? 0) > 1),
    );
  const event = rows.find((r) =>
    a.workflow
      ? /failed|failure|cancelled|succeeded|completed/i.test(r.quote)
      : a.security
        ? /sign.in|login|security alert|suspicious|new device/i.test(r.quote)
        : false,
  );
  const focus =
    event ||
    deadlines.at(-1) ||
    due.at(-1) ||
    tasks[0] ||
    rows.find(
      (r) => r.tags.includes("Decision") || r.tags.includes("Amount"),
    ) ||
    requests[0] ||
    summaryPoints(rows, 1)[0];
  const linksFor = (quote: string) =>
    a.content.parts.find((p) => p.text.includes(quote))?.links || [];
  const actionRow = tasks[0] || requests[0];
  const run = a.content.parts.find(
    (p) =>
      p.links.length &&
      /\b(?:run|workflow|logs|job|build)\b/i.test(p.text) &&
      !injection.test(p.text),
  );
  let href: string | undefined;
  if (!a.security) {
    if (a.workflow) href = run?.links.length === 1 ? run.links[0] : undefined;
    else if (actionRow) {
      const i = a.content.parts.findIndex((p) =>
        p.text.includes(actionRow.quote),
      );
      const next = a.content.parts[i + 1];
      const nearby =
        next &&
        /^(?:open|view|start|submit|access|assignment|task|course|training)\b/i.test(
          next.text,
        ) &&
        !injection.test(next.text) &&
        !marketing.test(next.text)
          ? next.links
          : [];
      const links = linksFor(actionRow.quote);
      if (links.length === 1) href = links[0];
      else if (!links.length && nearby.length === 1) href = nearby[0];
    }
  }
  const reply = canSuggest(m) && requests.length > 0;
  const step = m.labels.includes("SENT")
    ? ""
    : a.security
      ? "Review recent activity on the account’s official security page. Open it directly."
      : a.workflow
        ? "Review the workflow run and its logs."
        : reply
          ? requests.length === 1
            ? requests[0].tags.includes("Question")
              ? "Answer the sender’s question."
              : "Reply with what you can confirm."
            : `Respond to the sender’s ${requests.length} requests.`
          : actionRow
            ? action(concise(actionRow.quote))
            : "";
  const count = { Short: 0, Normal: 3, Detailed: 5 }[detail];
  // Offer only complete, source-bound propositions to the local composer.
  // A model cannot add a number, invert a decision or supply an action URL.
  const ranked = [
    ...new Set([
      focus,
      ...rows.filter(
        (r) =>
          r.tags.includes("Blocker") ||
          /\b(?:rescheduled|postponed|cancelled|canceled)\b/i.test(r.quote),
      ),
      ...due.slice().reverse(),
      ...requests.filter((r) => included.has(r)),
      ...rows.filter(
        (r) => r.tags.includes("Amount") || r.tags.includes("Decision"),
      ),
      ...summaryPoints(rows, 12),
    ]),
  ].filter((r) => r !== undefined);
  const choices = ranked
    .filter(
      (r) =>
        !(
          a.bulk &&
          tasks.length &&
          !requested.has(r) &&
          !due.includes(r) &&
          !r.tags.includes("Amount")
        ),
    )
    .slice(0, 12)
    .map((r, ref) => {
      const raw = concise(r.quote);
      const variants = [raw];
      if (
        requested.has(r) &&
        !r.tags.includes("Question") &&
        !m.labels.includes("SENT")
      )
        variants.unshift(action(raw));
      if (requested.has(r) && !a.automated && !m.labels.includes("SENT")) {
        const request =
          /^(?:can|could|would) you (?:please )?(share|send|confirm|provide|submit|review|check|upload|approve|complete) (.{1,120})\?$/i.exec(
            raw,
          );
        if (request && !/\b(?:my|your|our|me|us|you)\b/i.test(request[2]))
          variants.unshift(
            "The sender asks you to " +
              request[1].toLowerCase() +
              " " +
              request[2] +
              ".",
          );
      }
      const schedule =
        /^(?:can|could) we (?:meet|schedule a meeting) (.{1,84})\?$/i.exec(raw);
      if (schedule && !m.labels.includes("SENT"))
        variants.unshift("The sender proposes meeting " + schedule[1] + ".");
      const update =
        /^the deadline (?:was moved|has moved|moved|has changed) to (.{1,70})\.$/i.exec(
          raw,
        );
      if (update) variants.unshift("The new deadline is " + update[1] + ".");
      const failed =
        /^(?:the )?workflow run (.{1,70}) (?:has )?failed\.?$/i.exec(raw);
      if (a.workflow && failed)
        variants.unshift("The " + failed[1] + " workflow failed.");
      if (
        !m.labels.includes("SENT") &&
        /^can you (?:please )?[a-z].*\?$/i.test(raw)
      )
        variants.push(
          "The sender asks if you can " +
            raw.replace(/^can you (?:please )?/i, "").slice(0, -1) +
            ".",
        );
      return {
        ref,
        essential:
          ref === 0 ||
          r.tags.some((k) =>
            [
              "Question",
              "Request",
              "Amount",
              "Decision",
              "Date",
              "Blocker",
            ].includes(k),
          ),
        variants: [...new Set(variants)],
        source: r.quote,
      };
    });
  const essential = choices
    .slice(0, count + 1)
    .filter((x) => x.essential)
    .map((x) => x.ref);
  const local = choices
    .slice(0, count + 1)
    .map(({ ref, variants }) => ({ ref, text: variants[0] }));
  return {
    choices,
    essential,
    local,
    step,
    href,
    uncertain,
    reply,
    security: a.security,
    workflow: a.workflow,
    automated: a.automated,
    deadline:
      !a.security && !uncertain
        ? (deadlines.at(-1) || due.at(-1))?.quote
        : undefined,
  };
}
type Digest = ReturnType<typeof digest>;
export function validated(raw: string | null, d: Digest): Claim[] | null {
  try {
    const output: unknown = JSON.parse(raw || "");
    if (
      !Array.isArray(output) ||
      !output.length ||
      output.length !== d.local.length ||
      output[0]?.ref !== 0
    )
      return null;
    const seen = new Set<number>();
    for (const item of output) {
      if (
        !item ||
        Object.keys(item).sort().join() !== "ref,text" ||
        !Number.isInteger(item.ref) ||
        seen.has(item.ref) ||
        !d.choices[item.ref]?.variants.includes(item.text)
      )
        return null;
      seen.add(item.ref);
    }
    if (d.essential.some((ref) => !seen.has(ref))) return null;
    return output;
  } catch {
    return null;
  }
}

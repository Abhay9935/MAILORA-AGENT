export const tones = ["Friendly", "Formal", "Brief"] as const;
export type ReplyStyle = {
  tone: (typeof tones)[number];
  greeting: string;
  closing: string;
  name: string;
  days: number;
};
export const defaults: ReplyStyle = {
  tone: "Friendly",
  greeting: "",
  closing: "",
  name: "",
  days: 0,
};

// Derive a suggestion from patterns only, never copy a message or a recipient.
export function inferStyle(bodies: string[]) {
  const salutations: string[] = [],
    signoffs: string[] = [],
    lengths: number[] = [];
  for (const raw of bodies) {
    const body = raw
      .split(/\n(?:>|On .+ wrote:|-----Original Message-----)/i)[0]
      .trim();
    if (!body) continue;
    lengths.push(body.split(/\s+/).length);
    const first = /^(hi|hey|hello|dear|good morning)\b/i.exec(body)?.[1];
    if (first) salutations.push(first.toLowerCase());
    const last = body
      .split("\n")
      .slice(-4)
      .map((s) => s.trim())
      .find((s) =>
        /^(best|thanks|thank you|kind regards|regards|sincerely|cheers|best regards)[,.!]?$/i.test(
          s,
        ),
      );
    if (last) signoffs.push(last.toLowerCase().replace(/[,.!]$/, ""));
  }
  function common(words: string[]) {
    const counts = new Map<string, number>();
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
    const first = [...counts].sort((a, b) => b[1] - a[1])[0];
    return first && first[1] >= 2
      ? first[0][0].toUpperCase() + first[0].slice(1)
      : "";
  }
  const greeting = common(salutations),
    closing = common(signoffs);
  const tone: ReplyStyle["tone"] =
    greeting === "Dear" || /regards|sincerely/i.test(closing)
      ? "Formal"
      : lengths.sort((a, b) => a - b)[Math.floor(lengths.length / 2)] <= 35
        ? "Brief"
        : "Friendly";
  return { count: lengths.length, tone, greeting, closing };
}

export function wrapReply(text: string, style: ReplyStyle, from: string) {
  const who = /^\s*"?([\p{L}][\p{L}'’-]{0,30})(?:\s+[^<>]*|"?\s*)</u.exec(
    from,
  )?.[1];
  const opening =
    style.greeting.trim() || (style.tone === "Formal" ? "Hello" : "Hi");
  const hello = opening.replace(/[,!]+$/, "") + (who ? " " + who : "") + ",";
  const sign =
    (
      style.closing.trim() ||
      (style.tone === "Formal" ? "Kind regards" : "Best")
    ).replace(/,+$/, "") + ",";
  const body = text
    .trim()
    .replace(/^(?:hi|hello|hey|dear)\b[^\n]{0,54}[,!]\s*\n+/i, "")
    .replace(
      /\n+(?:kind regards|best regards|regards|thanks|best|sincerely|cheers),?\s*$/i,
      "",
    )
    .trim();
  return [hello, body, sign + (style.name ? "\n" + style.name : "")].join(
    "\n\n",
  );
}

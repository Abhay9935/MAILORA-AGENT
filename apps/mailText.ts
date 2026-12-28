// Keep the stored message intact. Clean up generated markup for display only.
export function readable(body: string) {
  return body
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(strong|b)\b[^>]*>(.*?)<\/\1>/gi, "**$2**")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(
      /^(\s*>\s*)?\[!(IMPORTANT|WARNING|TIP|NOTE|CAUTION)\]/gim,
      "$1**$2**",
    )
    .replace(/^([^\n<>]{1,90}:)(https?:\/\/)/gim, "$1 $2")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
export function formattedText(body: string) {
  const blocks = readable(body)
    .replace(/(<https?:\/\/[^<>\s]+>)(?=\p{L})/gu, "$1 ")
    .split(/\n[ \t]*\n/);
  const repeat = blocks.indexOf(blocks[0], 1);
  if (
    repeat > 0 &&
    blocks[0].length >= 40 &&
    blocks.length <= repeat * 2 &&
    blocks.slice(repeat).join("\n\n").length >= 80 &&
    blocks.slice(repeat).every((line, i) => line === blocks[i])
  )
    blocks.length = repeat;
  if (!blocks.some((s) => /^(to|for|of|with|in|at|on)$/i.test(s.trim())))
    return blocks.join("\n\n");
  const out: string[] = [];
  for (const block of blocks) {
    const prev = out.at(-1);
    if (
      prev &&
      !/[.!?:;]$/.test(prev) &&
      !prev.includes("\n") &&
      !block.includes("\n") &&
      !/^(?:[>#*|~-]|\s|\d+\.)/.test(prev) &&
      /^(?:\p{L}|<https?:|https?:)/u.test(block)
    )
      out[out.length - 1] += " " + block;
    else out.push(block);
  }
  return out.join("\n\n");
}
export function compact(body: string) {
  return readable(body)
    .replace(/https?:\/\/[^\s<>]+/gi, (raw) => {
      try {
        return new URL(raw).hostname;
      } catch {
        return "[link]";
      }
    })
    .replace(/^\s*>+\s?/gm, "")
    .replace(/\*\*|`/g, "")
    .trim();
}

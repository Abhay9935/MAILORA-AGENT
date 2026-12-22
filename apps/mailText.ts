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

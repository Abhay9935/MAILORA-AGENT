// A successful, workspace-checked Gmail request already proves the session is
// valid. Focus, manual refresh and failed checks still use the session endpoint.
export function needsSessionCheck(now: number, lastCheck: number) {
  return !lastCheck || now < lastCheck || now - lastCheck >= 120000;
}

export function refreshPeriod(path: string) {
  switch (path.split("?")[0]) {
    case "/contact-tones":
    case "/reply-style":
    case "/signature":
    case "/memory":
    case "/mailboxes":
    case "/members":
    case "/away":
    case "/cleanup":
    case "/briefing":
    case "/style-learning":
    case "/google/labels":
    case "/priority":
    case "/settings":
    case "/google/status":
    case "/engine":
    case "/snooze":
      return 900000;
    case "/google/calendar":
    case "/modes":
    case "/outbox":
    case "/google/messages":
    case "/status":
    case "/ai":
      return 300000;
    default:
      return 30000;
  }
}

// A visible quiet mailbox backs off after five empty checks. A change
// starts another burst, while errors and rate limits avoid tight retries.
export function nextMailCheck(
  quiet: number,
  result: { checked?: boolean; changed?: boolean },
) {
  const count = result.changed
    ? 0
    : result.checked
      ? Math.min(5, quiet + 1)
      : 5;
  return { quiet: count, delay: count >= 5 ? 120000 : 30000 };
}

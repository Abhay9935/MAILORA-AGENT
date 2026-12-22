// Only session metadata needs frequent checks. Active views reconcile less often
// even when the server reports no new revisions (e.g. an older message deletion).
export function pollDelay(quiet: number, idleMs: number) {
  if (idleMs >= 300000) return 300000;
  if (quiet >= 6) return 120000;
  return quiet >= 3 ? 60000 : 30000;
}

import { spare } from "./allowance";
type Settings = {
  SCHEDULE_TOKEN: string;
  SECONDARY_SCHEDULE_TOKEN?: string;
  MAILORA_SECONDARY_CRON?: string;
  MAILORA_PRIMARY_USAGE?: string;
  MAILORA_SECONDARY_USAGE?: string;
};
const primary = "https://mailora-agent.pages.dev";
const secondary = "https://mailora-secondary.edgeone.dev";
async function run(host: string, token: string, minute: number) {
  for (let slot = 0; slot < 3; slot++) {
    const response = await fetch(host + "/api/internal/sync", {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(9000),
      headers: {
        Authorization: "Bearer " + token,
        "X-Mailora-Slot": String(slot),
        "X-Mailora-Minute": String(minute),
      },
    });
    if (host === secondary && response.status === 409) return;
    if (response.status !== 204) throw Error("Sync unavailable");
    if (response.headers.get("X-Mailora-More") !== "1") break;
  }
}
// Per-isolate backoff. The durable minute/slot claim at the receiver remains
// authoritative across restarts. Never retry a possibly completed send.
let failures = 0,
  until = 0;
export default {
  async scheduled(event: ScheduledController, env: Settings) {
    if (!env.SCHEDULE_TOKEN) throw Error("Missing scheduler token");
    const now = Date.now(),
      minute = Math.floor((event.scheduledTime || now) / 60000);
    const jobs = [run(primary, env.SCHEDULE_TOKEN, minute)];
    if (
      env.MAILORA_SECONDARY_CRON === "true" &&
      now >= until &&
      spare("primary", env.MAILORA_PRIMARY_USAGE) &&
      spare("secondary", env.MAILORA_SECONDARY_USAGE)
    ) {
      const token = env.SECONDARY_SCHEDULE_TOKEN;
      if (!token || token.length < 32 || token === env.SCHEDULE_TOKEN)
        jobs.push(
          Promise.reject(Error("Missing separate scheduler credential")),
        );
      else
        jobs.push(
          run(secondary, token, minute).then(
            () => {
              failures = until = 0;
            },
            () => {
              until = now + 60000 * 2 ** Math.min(5, ++failures);
              throw Error("Secondary sync unavailable");
            },
          ),
        );
    }
    const results = await Promise.allSettled(jobs);
    if (results.some((r) => r.status === "rejected"))
      throw Error("Scheduled sync unavailable");
  },
};

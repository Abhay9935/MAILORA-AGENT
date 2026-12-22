// No public route. This Worker holds no Gmail credentials or database binding.
export default {
  async scheduled(
    _event: ScheduledController,
    env: { SCHEDULE_TOKEN: string },
  ) {
    if (!env.SCHEDULE_TOKEN) throw Error("Missing scheduler token");
    // Separate requests keep each mailbox within the Pages invocation limits.
    for (let i = 0; i < 3; i++) {
      const response = await fetch(
        "https://mailora-agent.pages.dev/api/internal/sync",
        {
          method: "POST",
          redirect: "manual",
          headers: {
            Authorization: "Bearer " + env.SCHEDULE_TOKEN,
            "X-Mailora-Slot": String(i),
          },
        },
      );
      if (!response.ok) throw Error("Sync failed: " + response.status);
      if (response.headers.get("X-Mailora-More") !== "1") break;
    }
  },
};

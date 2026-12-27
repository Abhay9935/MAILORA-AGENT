import { nextMailCheck } from "../inboxCache";
import { api, refreshPaths } from "./shared";

// A visible tab owns the timer until it goes offline, hides or closes.
// Other tabs only receive a signal to reload their own workspace data.
export function startMailChecks(workspace: string) {
  const name = "mailora-check-" + workspace;
  const channel =
    typeof BroadcastChannel === "function" ? new BroadcastChannel(name) : null;
  const reload = () => refreshPaths("/google/messages", "/away");
  if (channel) channel.onmessage = () => void reload();
  let owner: AbortController | undefined;
  let quiet = 0;
  let failures = 0;

  async function poll(signal: AbortSignal) {
    while (!signal.aborted) {
      const start = Date.now();
      let result = { checked: false, changed: false };
      try {
        result = await api(
          "/google/check-new",
          {},
          AbortSignal.timeout?.(25000),
        );
        failures = 0;
        if (result.changed && !signal.aborted) {
          channel?.postMessage("refresh");
          void reload();
        }
      } catch {
        failures = Math.min(3, failures + 1);
      }
      const next = nextMailCheck(quiet, result);
      quiet = next.quiet;
      if (signal.aborted) return;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(
          done,
          Math.max(
            1000,
            Math.max(
              next.delay,
              failures ? Math.min(300000, 60000 * 2 ** failures) : 0,
            ) -
              (Date.now() - start),
          ),
        );
        function done() {
          clearTimeout(timer);
          signal.removeEventListener("abort", done);
          resolve();
        }
        signal.addEventListener("abort", done, { once: true });
      });
    }
  }
  function stop() {
    owner?.abort();
    owner = undefined;
  }
  function update() {
    if (document.hidden || !navigator.onLine) return stop();
    if (owner) return;
    owner = new AbortController();
    const signal = owner.signal;
    if (channel && navigator.locks) {
      void navigator.locks
        .request(name, { signal }, () => poll(signal))
        .catch(() => {
          if (!signal.aborted) void poll(signal);
        });
    } else void poll(signal);
  }
  update();
  document.addEventListener("visibilitychange", update);
  window.addEventListener("online", update);
  window.addEventListener("offline", stop);
  window.addEventListener("pagehide", stop);
  window.addEventListener("pageshow", update);
  return () => {
    stop();
    channel?.close();
    document.removeEventListener("visibilitychange", update);
    window.removeEventListener("online", update);
    window.removeEventListener("offline", stop);
    window.removeEventListener("pagehide", stop);
    window.removeEventListener("pageshow", update);
  };
}

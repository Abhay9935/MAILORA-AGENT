import { useMutation } from "@tanstack/react-query";
import { api, refreshPaths } from "./shared";
export default function Push({
  enabled,
  fast,
  watch,
}: {
  enabled: boolean;
  fast: boolean;
  watch: number;
}) {
  const change = useMutation({
    mutationFn: () => api("/google/fast", { enabled: !fast }),
    onSuccess: () => refreshPaths("/google/status"),
  });
  const supported =
    "PushManager" in window &&
    "Notification" in window &&
    "serviceWorker" in navigator;
  const request = useMutation({
    mutationFn: async () => {
      if (enabled) {
        await api("/push", { endpoint: null });
        return;
      }
      if ((await Notification.requestPermission()) !== "granted")
        throw Error("Allow notifications in your browser settings first.");
      const { publicKey } = await api("/push/key", {});
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const key = existing?.options.applicationServerKey;
      if (
        existing &&
        (!key ||
          btoa(String.fromCharCode(...new Uint8Array(key)))
            .replaceAll("+", "-")
            .replaceAll("/", "_")
            .replace(/=+$/, "") !== publicKey)
      ) {
        if (
          !confirm(
            "Replace this browser’s previous Mailora notification subscription?",
          )
        )
          return;
        await existing.unsubscribe();
      }
      const sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: publicKey,
      });
      await api("/push", { endpoint: sub.endpoint, publicKey });
    },
    onSuccess: async () => {
      await refreshPaths("/google/status");
    },
  });
  return (
    <section className="card">
      <h2>New mail alerts</h2>
      <p>
        One browser per account. Alerts arrive after sync, even when signed out.
        They hide message details and respect quiet hours. Turning them on here
        replaces the previous device.
      </p>
      {supported || enabled ? (
        <button
          className="btn"
          disabled={request.isPending}
          onClick={() => request.mutate()}
        >
          {enabled ? "Turn off alerts" : "Enable browser alerts"}
        </button>
      ) : (
        <p>This browser does not support push alerts.</p>
      )}
      {enabled && (
        <>
          <p>
            {fast
              ? watch > Date.now()
                ? "Gmail push registered. Scheduled checks continue as a backup."
                : "Faster checks are on. Mailora checks about every 30 seconds while visible after the first sync. Background alerts follow scheduled sync."
              : "Faster alerts use Google delivery when configured or check about every 30 seconds while Mailora is visible."}{" "}
            After five quiet checks, Mailora checks every two minutes until new
            mail arrives. Checks may slow down at free limits.
          </p>
          <button
            className="btn"
            disabled={change.isPending || request.isPending}
            onClick={() => change.mutate()}
          >
            {fast ? "Use scheduled alerts only" : "Enable faster alerts"}
          </button>
          {change.error && <p role="alert">{change.error.message}</p>}
        </>
      )}
      {request.error && <p role="alert">{request.error.message}</p>}
    </section>
  );
}

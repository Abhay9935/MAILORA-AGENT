import { useEffect, useState } from "react";
import { api } from "./shared";
import "./PushPreferences.css";

const labels = {
  urgent: "Urgent emails",
  deadline: "Upcoming deadlines",
  business: "Business inquiries",
  approval: "Decisions awaiting approval",
  meeting: "Meeting reminders",
  failure: "Failed workflows",
  brief: "Daily executive briefings",
};
type Category = keyof typeof labels;
type Preferences = {
  categories: Category[];
  zone: string;
  quiet: { start: string; end: string } | null;
  previews: boolean;
};

function defaults(): Preferences {
  return {
    categories: ["urgent", "approval", "failure"],
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    quiet: null,
    previews: false,
  };
}

async function readDevice() {
  const { publicKey } = await api<{ publicKey: string | null }>("/push");
  // A missing worker leaves ready pending indefinitely.
  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(reject, 10000)),
  ]);
  const manager = registration.pushManager;
  const subscription = await manager.getSubscription();
  const { preferences } = subscription
    ? await api<{ preferences: Preferences | null }>("/push/status", {
        endpoint: subscription.endpoint,
      })
    : { preferences: null };
  return { publicKey, manager, subscription, preferences };
}

export function PushPreferences() {
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const [notice, notify] = useState("");
  async function reset() {
    if (
      !confirm("Stop MailOS push alerts for all browsers, including this one?")
    )
      return;
    setBusy(true);
    notify("");
    try {
      await api("/push/reset", { confirm: "DISABLE_ALL" });
      refresh(revision + 1);
      notify(
        "All server registrations removed. Browser permissions are unchanged.",
      );
    } catch {
      notify("Unable to confirm removal. Check your connection and retry.");
    } finally {
      setBusy(false);
    }
  }
  const supported =
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  return (
    <section className="card push-settings" aria-labelledby="push-title">
      <h2 id="push-title">Push notifications</h2>
      {supported ? (
        <DeviceSettings key={revision} busy={busy} setBusy={setBusy} />
      ) : (
        <p>
          Push needs HTTPS and a supported browser. On iPhone or iPad with iOS
          or iPadOS 16.4 or later, add MailOS to the Home Screen and open it
          from there.
        </p>
      )}
      <details>
        <summary>Lost a device or reached the three-browser limit?</summary>
        <p>
          Remove all push registrations, then re-enable alerts on trusted
          devices. Already queued alerts may still arrive.
        </p>
        <button type="button" className="btn" disabled={busy} onClick={reset}>
          Stop alerts on all devices
        </button>
        <p role="status">{notice}</p>
      </details>
    </section>
  );
}

function DeviceSettings({
  busy,
  setBusy,
}: {
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const [device, setDevice] =
    useState<Awaited<ReturnType<typeof readDevice>>>();
  const [prefs, edit] = useState(defaults);
  const [error, fail] = useState("");
  const [status, announce] = useState("");
  const [attempt, retry] = useState(0);

  useEffect(() => {
    let active = true;
    readDevice()
      .then((data) => {
        if (!active) return;
        setDevice(data);
        if (data.preferences) edit(data.preferences);
      })
      .catch(() => {
        if (active) fail("Could not check this browser’s push settings.");
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  if (!device)
    return error ? (
      <div className="row">
        <p role="alert">{error}</p>
        <button
          type="button"
          className="btn"
          onClick={() => {
            fail("");
            retry(attempt + 1);
          }}
        >
          Retry
        </button>
      </div>
    ) : (
      <p role="status">Checking this browser…</p>
    );

  const { publicKey, manager, subscription, preferences } = device;
  const blocked = Notification.permission === "denied";
  const invalid =
    !prefs.categories.length ||
    (prefs.quiet &&
      (!prefs.quiet.start ||
        !prefs.quiet.end ||
        prefs.quiet.start === prefs.quiet.end));

  async function save() {
    if (!publicKey || invalid || blocked) return;
    setBusy(true);
    fail("");
    announce("");
    try {
      // Subscribe directly from this click to retain transient user activation.
      const sub =
        subscription ??
        (await manager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: Uint8Array.from(
            atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")),
            (c) => c.charCodeAt(0),
          ),
        }));
      setDevice({ publicKey, manager, subscription: sub, preferences });
      await api("/push", { subscription: sub.toJSON(), preferences: prefs });
      setDevice({ publicKey, manager, subscription: sub, preferences: prefs });
      announce("Preferences saved for this browser.");
    } catch (e) {
      fail(
        e instanceof DOMException
          ? "Subscription unavailable. Check your browser permissions and try again."
          : "Could not confirm the save. Check your connection and device limit, then retry.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    if (!subscription) return;
    setBusy(true);
    fail("");
    announce("");
    try {
      await api("/push/remove", { endpoint: subscription.endpoint });
      setDevice({ publicKey, manager, subscription, preferences: null });
      await subscription.unsubscribe();
      setDevice({ publicKey, manager, subscription: null, preferences: null });
      edit(defaults());
      announce("Push disabled for this browser.");
    } catch {
      fail(
        "Could not confirm removal. Retry or block notifications in browser settings.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!publicKey && <p>Push is not configured on this server.</p>}
      {blocked && (
        <p>
          Notifications are blocked. Allow notifications in site settings and
          reload MailOS.
        </p>
      )}
      {publicKey && !blocked && (
        <>
          <p>
            {preferences ? "On" : "Off"} for this browser. Alerts continue after
            sign-out. Enable only on a private device. MailOS saves your browser
            subscription and preferences on the server.
          </p>
          <fieldset
            disabled={busy}
            onChange={() => {
              announce("");
              fail("");
            }}
          >
            <legend>Notify me about</legend>
            <div className="push-options">
              {(Object.keys(labels) as Category[]).map((id) => (
                <label key={id}>
                  <input
                    type="checkbox"
                    checked={prefs.categories.includes(id)}
                    onChange={(ev) =>
                      edit({
                        ...prefs,
                        categories: ev.target.checked
                          ? [...prefs.categories, id]
                          : prefs.categories.filter((c) => c !== id),
                      })
                    }
                  />
                  {labels[id]}
                </label>
              ))}
            </div>
            <label>
              <input
                type="checkbox"
                checked={prefs.previews}
                onChange={(ev) =>
                  edit({ ...prefs, previews: ev.target.checked })
                }
              />
              Show the category on the lock screen
            </label>
            <p>
              By default alerts hide the category. Senders, subjects and message
              text stay private.
            </p>
            <label>
              <input
                type="checkbox"
                checked={!!prefs.quiet}
                onChange={(ev) =>
                  edit({
                    ...prefs,
                    quiet: ev.target.checked
                      ? { start: "22:00", end: "07:00" }
                      : null,
                  })
                }
              />
              Quiet hours ({prefs.zone})
            </label>
            {prefs.quiet && (
              <div className="row">
                {(["start", "end"] as const).map((key) => (
                  <label key={key}>
                    {key === "start" ? "From" : "Until"}
                    <input
                      type="time"
                      required
                      value={prefs.quiet![key]}
                      onChange={(ev) =>
                        edit({
                          ...prefs,
                          quiet: { ...prefs.quiet!, [key]: ev.target.value },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            )}
            {invalid && (
              <p role="alert">
                {!prefs.categories.length
                  ? "Choose at least one category."
                  : "Select two different times."}
              </p>
            )}
          </fieldset>
        </>
      )}
      {(subscription || (publicKey && !blocked)) && (
        <div className="row">
          {publicKey && !blocked && (
            <button
              type="button"
              className="btn primary"
              disabled={busy || !!invalid}
              onClick={save}
            >
              {preferences
                ? "Save notification preferences"
                : "Enable notifications"}
            </button>
          )}
          {subscription && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={disable}
            >
              Disable notifications
            </button>
          )}
        </div>
      )}
      <p role="status">{busy ? "Updating notifications…" : status}</p>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

import { useEffect, useState } from "react";
import { Download, RefreshCw, WifiOff } from "lucide-react";

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
const standalone = matchMedia("(display-mode: standalone)");
function installed() {
  return (
    standalone.matches ||
    !!(navigator as Navigator & { standalone?: boolean }).standalone
  );
}
function guidance() {
  const ua = navigator.userAgent;
  if (
    /iPhone|iPod|iPad/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  )
    return "Open in Safari, tap Share, then Add to Home Screen. Enable Open as Web App when offered.";
  if (/Android/.test(ua))
    return "In Chrome, open the menu and choose Add to Home screen, then Install if offered.";
  if (/Mac/.test(ua) && !/Chrome|Edg/.test(ua))
    return "In Safari on macOS Sonoma or later, choose File → Add to Dock.";
  return "In Chrome or Edge, use the install icon in the address bar or the browser’s Apps menu when available.";
}

export function Installation() {
  const [prompt, offer] = useState<InstallEvent>();
  const [active, mark] = useState(installed);
  const [notice, say] = useState("");
  useEffect(() => {
    function available(e: Event) {
      e.preventDefault();
      offer(e as InstallEvent);
      mark(false);
      say("");
    }
    function complete() {
      mark(true);
      offer(undefined);
    }
    const change = () => mark(installed());
    window.addEventListener("beforeinstallprompt", available);
    window.addEventListener("appinstalled", complete);
    standalone.addEventListener("change", change);
    return () => {
      window.removeEventListener("beforeinstallprompt", available);
      window.removeEventListener("appinstalled", complete);
      standalone.removeEventListener("change", change);
    };
  }, []);
  return (
    <section className="card device-install">
      <img src="/mark.svg" alt="" width="48" />
      <div>
        <h2>{active ? "MailOS is installed" : "Install MailOS"}</h2>
        <p>
          {active
            ? "Launch from your device to work in a separate window."
            : !isSecureContext
              ? "Installation requires HTTPS."
              : guidance()}
        </p>
        {notice && <p role="status">{notice}</p>}
      </div>
      {prompt && !active && (
        <button
          className="btn primary"
          onClick={async () => {
            offer(undefined);
            try {
              await prompt.prompt();
              const { outcome } = await prompt.userChoice;
              say(
                outcome === "accepted"
                  ? "Installation requested."
                  : "You can install later from the browser menu.",
              );
            } catch {
              say("Use the browser menu to install instead.");
            }
          }}
        >
          <Download /> Install app
        </button>
      )}
    </section>
  );
}

// Never reload another client on controllerchange. That tab may be composing.
export function UpdateNotice() {
  const [waiting, set] = useState<ServiceWorker>();
  const [error, warn] = useState("");
  const [changed, mark] = useState(false);
  useEffect(() => {
    if (!isSecureContext || !("serviceWorker" in navigator)) {
      warn(
        "Offline launch requires a secure browser with service worker support.",
      );
      return;
    }
    let registration: ServiceWorkerRegistration | undefined;
    const workers = navigator.serviceWorker;
    let controller = workers.controller;
    function change() {
      if (controller) mark(true);
      controller = workers.controller;
    }
    function watch() {
      if (!registration) return;
      if (registration.waiting) set(registration.waiting);
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed" && workers.controller) set(worker);
        if (worker.state === "redundant" && !registration?.active)
          warn("Offline setup failed. Reconnect and reload to retry.");
      });
    }
    const check = () => {
      navigator.clearAppBadge?.().catch(() => {});
      if (navigator.onLine) void registration?.update().catch(() => {});
    };
    workers.addEventListener("controllerchange", change);
    workers
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
        watch();
        reg.addEventListener("updatefound", watch);
      })
      .catch(() =>
        warn("Offline setup unavailable. Reconnect and reload to retry."),
      );
    check();
    window.addEventListener("online", check);
    window.addEventListener("focus", check);
    const interval = setInterval(check, 3600000);
    return () => {
      clearInterval(interval);
      workers.removeEventListener("controllerchange", change);
      registration?.removeEventListener("updatefound", watch);
      window.removeEventListener("online", check);
      window.removeEventListener("focus", check);
    };
  }, []);
  if (!waiting && !changed && !error) return null;
  function apply() {
    if (document.querySelector('[data-unsaved-draft="true"], dialog[open]')) {
      warn("Save your draft and close open dialogs before updating.");
      return;
    }
    if (changed || waiting?.state === "activated") location.reload();
    else if (waiting) {
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        applyAfterActivation,
        { once: true },
      );
      waiting.postMessage("SKIP_WAITING");
    }
    function applyAfterActivation() {
      if (!document.querySelector('[data-unsaved-draft="true"], dialog[open]'))
        location.reload();
    }
  }
  return (
    <div role="status" className="device-notice">
      {error}
      {(waiting || changed) && (
        <>
          MailOS update available. Save your work first.
          <button className="btn" onClick={apply}>
            <RefreshCw />
            Update and reload
          </button>
        </>
      )}
    </div>
  );
}

export function Connection({ offline }: { offline: boolean }) {
  if (!offline) return null;
  return (
    <div role="status" className="device-notice">
      <WifiOff size={18} /> Offline · Workspace data may be outdated.{" "}
      <a href="#Device">Open device drafts</a>
    </div>
  );
}

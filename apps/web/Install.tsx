import { useState, useSyncExternalStore } from "react";
type InstallPrompt = Event & { prompt: () => Promise<{ outcome: string }> };
let available: InstallPrompt | null = null;
const listeners = new Set<() => void>();
function update(event: InstallPrompt | null) {
  available = event;
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    update(event as InstallPrompt);
  });
  window.addEventListener("appinstalled", () => update(null));
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
export default function Install() {
  const prompt = useSyncExternalStore(subscribe, () => available);
  const [help, setHelp] = useState(false);
  if (
    matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone
  )
    return null;
  return (
    <div className="my-3">
      <button
        type="button"
        className="btn"
        onClick={async () => {
          if (!prompt) {
            setHelp(!help);
            return;
          }
          update(null);
          try {
            await prompt.prompt();
          } catch {
            setHelp(true);
          }
        }}
      >
        Install Mailora
      </button>
      {help && (
        <p role="status">
          <strong>iPhone or iPad</strong> — open Safari and choose Share → Add
          to Home Screen.
          <br />
          <strong>Android</strong> — use Chrome’s menu → Install app or Add to
          Home screen.
          <br />
          <strong>Desktop</strong> — look for the install icon in Chrome or
          Edge.
          <br />
          You need internet access to read mail.
        </p>
      )}
    </div>
  );
}

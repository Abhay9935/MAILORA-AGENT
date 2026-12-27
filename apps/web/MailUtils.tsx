import "./Mail.css";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Panel({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      className="mx-dialog"
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      aria-label={title}
    >
      <div className="mx-row mx-dialog-heading">
        <h2>{title}</h2>
        <button type="button" aria-label="Close" onClick={close}>
          <X size={17} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export const day = 86400000;
export function localTime(timestamp: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(timestamp);
  return parts.replace(" ", "T");
}

// ISO wall clock -> UTC, adjusting for zone offsets including DST.
export function utcTime(wall: string, zone: string) {
  const initial = Date.parse(wall + "Z");
  let result = initial;
  for (let i = 0; i < 3; i++) {
    const current = localTime(result, zone);
    if (current === wall) return new Date(result).toISOString();
    result += initial - Date.parse(current + "Z");
  }
  throw Error("This time does not exist in the selected time zone.");
}

// Treat display names as untrusted. Only accept plain addresses or a
// single explicit bracketed mailbox per entry. Leave complex syntax to review.
export function addresses(text: string) {
  const entries = text.replace(/"(?:[^"\\]|\\.)*"/g, "").split(",");
  const result = new Set<string>();
  for (const entry of entries) {
    const trimmed = entry.trim();
    const candidate = trimmed.match(/^[^<>]*<([^<>]+)>$/)?.[1] ?? trimmed;
    if (/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(candidate))
      result.add(candidate);
  }
  return [...result];
}

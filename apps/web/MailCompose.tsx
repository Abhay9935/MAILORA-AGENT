import { MailTemplates } from "./MailTemplates";
import { MailEditor } from "./MailEditor";
import { useEffect, useState, useRef } from "react";
import { Send } from "lucide-react";
import { api, refresh, useData } from "./shared";
import { Panel } from "./MailUtils";
export type Draft = {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  threadId?: string;
  rich?: boolean;
  files?: File[];
  originalDraft?: string;
};
export const empty: Draft = { to: "", cc: "", bcc: "", subject: "", body: "" };
export type Contact = { name: string; email: string };
function Suggestions() {
  const contacts = useData<Contact[]>("/google/contacts");
  return (
    <datalist id="recipients">
      {contacts.data?.map((c) => (
        <option key={c.email} value={c.email}>
          {c.name}
        </option>
      ))}
    </datalist>
  );
}
async function encode(file: File) {
  if (file.size > 975000 || !/^[a-zA-Z0-9 _.-]{1,100}$/.test(file.name))
    throw Error(
      "Attachments require simple filenames and a maximum size of 975 KB each.",
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { name: file.name, data: btoa(binary) };
}
export function Compose({
  initial,
  contacts,
  close,
  notify,
}: {
  initial: Draft;
  contacts: boolean;
  close: () => void;
  notify: (text: string) => void;
}) {
  const { files: initialFiles, originalDraft, ...message } = initial;
  const [draft, set] = useState(message);
  const signature = useData<{ text: string }>("/signature");
  const [editingSignature, editSignature] = useState<string>();
  const [updating, update] = useState(false);
  const [files, setFiles] = useState<File[]>(initialFiles || []);
  const [busy, lock] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const draftId = useRef<string | undefined>(originalDraft);
  const key = useRef(crypto.randomUUID());
  const [delay, setDelay] = useState("0");
  const [when, schedule] = useState("");
  const saving = useRef(false);
  const [pendingSave, retry] = useState(0);
  const requested = useRef(false);
  const revision = useRef(0);
  async function save() {
    if (saving.current) {
      requested.current = true;
      return;
    }
    saving.current = true;
    const current = revision.current;
    setStatus("Saving…");
    try {
      const result = await api<{ id: string }>("/google/draft", {
        ...draft,
        draftId: draftId.current,
        attachments: await Promise.all(files.map(encode)),
      });
      draftId.current = result.id;
      if (current === revision.current) setStatus("Saved in Gmail drafts");
    } catch (err) {
      setStatus("Draft not saved · " + (err as Error).message);
    } finally {
      saving.current = false;
      if (requested.current && !originalDraft) {
        requested.current = false;
        retry((i) => i + 1);
      }
    }
  }
  useEffect(() => {
    if (
      originalDraft ||
      !revision.current ||
      busy ||
      !draft.to ||
      (!draft.subject && !draft.body)
    )
      return;
    const timer = setTimeout(() => void save(), 2400);
    return () => clearTimeout(timer);
  }, [draft, busy, files, pendingSave]);
  return (
    <Panel
      title="Compose message"
      close={() => {
        if (
          !busy &&
          (!revision.current ||
            status.startsWith("Saved") ||
            confirm("Discard unsaved changes?"))
        )
          close();
      }}
    >
      <form
        onChange={() => {
          revision.current++;
          setStatus("");
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (saving.current) {
            setError("Draft save in progress. Try again shortly.");
            return;
          }
          const due = when
            ? Date.parse(when)
            : Number(delay)
              ? Date.now() + Number(delay) * 60000
              : undefined;
          if (due && due <= Date.now()) {
            setError("Select a future time.");
            return;
          }
          if (
            !confirm(
              [
                due
                  ? "Queue for delivery from " + new Date(due).toLocaleString()
                  : "Send now?",
                draft.to,
                draft.cc,
                draft.bcc,
                ...files.map((file) => "Attach " + file.name),
              ]
                .filter(Boolean)
                .join("\n"),
            )
          )
            return;
          lock(true);
          try {
            const { state } = await api("/google/send", {
              ...draft,
              key: key.current,
              due,
              attachments: await Promise.all(files.map(encode)),
            });
            notify(
              (state === "queued"
                ? "Queued. Cancel from Outbox before processing."
                : state === "sent"
                  ? "Sent."
                  : "Delivery " +
                    state +
                    ". Verify in Gmail Sent before retrying.") +
                (draftId.current
                  ? " Gmail keeps a separate autosaved draft."
                  : ""),
            );
            refresh();
            close();
          } catch (err) {
            setError(
              (err as Error).message +
                " Check Sent and Outbox before retrying.",
            );
            lock(false);
          }
        }}
      >
        {originalDraft && (
          <small>
            Editing a plain-text version. Saving manually replaces the Gmail
            draft. Sending leaves the draft in Gmail.
          </small>
        )}
        {contacts && <Suggestions />}
        {(["to", "cc", "bcc", "subject"] as const).map((k) => (
          <label key={k}>
            {k === "subject" ? "Subject" : k.toUpperCase()}
            <input
              value={draft[k]}
              maxLength={k === "subject" ? 180 : 900}
              required={k === "to"}
              type={k === "subject" ? "text" : "email"}
              multiple
              list={k === "subject" ? undefined : "recipients"}
              onChange={(e) => set({ ...draft, [k]: e.target.value })}
            />
          </label>
        ))}
        <MailEditor
          body={draft.body}
          rich={!!draft.rich}
          onChange={(body, rich) => {
            revision.current++;
            setStatus("");
            set({ ...draft, body, rich });
          }}
        />
        <MailTemplates
          content={{
            body: draft.body,
            subject: draft.subject,
            rich: !!draft.rich,
          }}
          disabled={busy}
          insert={(content) => {
            revision.current++;
            setStatus("");
            set({ ...draft, ...content });
          }}
        />
        <details>
          <summary>Signature</summary>
          <label>
            Plain text signature
            <textarea
              rows={3}
              maxLength={1500}
              value={editingSignature ?? signature.data?.text ?? ""}
              onChange={(e) => editSignature(e.target.value)}
            />
          </label>
          <div className="mx-row">
            <button
              type="button"
              disabled={busy || updating || editingSignature === undefined}
              onClick={async () => {
                update(true);
                try {
                  await api("/signature", { text: editingSignature });
                  await refresh();
                  editSignature(undefined);
                  setError("");
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  update(false);
                }
              }}
            >
              {updating
                ? "Saving…"
                : editingSignature?.trim() === ""
                  ? "Remove saved signature"
                  : "Save signature"}
            </button>
            <button
              type="button"
              disabled={!(editingSignature ?? signature.data?.text)?.trim()}
              onClick={() => {
                set({
                  ...draft,
                  body:
                    draft.body +
                    "\n\n-- \n" +
                    (editingSignature ?? signature.data?.text)?.trim(),
                });
                revision.current++;
                setStatus("");
              }}
            >
              Insert signature
            </button>
          </div>
          {signature.error && <p role="alert">{signature.error.message}</p>}
        </details>
        <label>
          Up to 3 files · 1 MB combined after encoding
          <input
            type="file"
            multiple
            onChange={(e) => {
              const selected = [...files, ...Array.from(e.target.files || [])];
              e.target.value = "";
              if (selected.length > 3) {
                setError("Choose up to three files.");
              } else {
                setFiles(selected);
                setError("");
              }
            }}
          />
        </label>
        {files.map((file, i) => (
          <div className="mx-row" key={i}>
            <strong>{file.name}</strong>
            <small>{Math.ceil(file.size / 1024)} KB</small>
            <button
              type="button"
              onClick={() => {
                setFiles(files.filter((_, j) => i !== j));
                revision.current++;
                setStatus("");
              }}
            >
              Remove
            </button>
          </div>
        ))}
        <div className="mx-row">
          <label>
            Delay in minutes · 0 sends now
            <input
              type="number"
              min="0"
              max="525600"
              required
              step="1"
              value={delay}
              disabled={!!when}
              onChange={(e) => setDelay(e.target.value)}
            />
          </label>
          <label>
            Schedule in device time
            <input
              type="datetime-local"
              value={when}
              onChange={(e) => schedule(e.target.value)}
            />
          </label>
        </div>
        <small>
          {status ||
            (originalDraft
              ? "Use Save draft to replace the original."
              : "Autosaves to Gmail with a recipient and text.")}
        </small>
        {(when || !!Number(delay)) && (
          <small>
            Cloud dispatch checks every 15 minutes. Delivery can be later than
            requested. Cancel in Outbox before processing starts.
          </small>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="mx-row">
          <button className="btn primary" disabled={busy}>
            <Send />
            {when || Number(delay) ? "Queue delivery" : "Send"}
          </button>
          <button
            type="button"
            disabled={busy || !draft.to}
            onClick={() => {
              if (
                !originalDraft ||
                confirm(
                  "Replace this Gmail draft with the current text and listed files? Formatting and external changes may be lost.",
                )
              )
                void save();
            }}
          >
            Save draft
          </button>
        </div>
      </form>
    </Panel>
  );
}

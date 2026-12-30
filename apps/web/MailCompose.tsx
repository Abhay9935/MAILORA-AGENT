import { WriteLocal } from "./WriteLocal";
import { PersonTone } from "./PersonTone";
import { placeholder, reviewWarnings } from "../draftChecks";
import { currentText } from "../inboxAnswers";
import { addresses } from "./MailUtils";
import type { ContactRecord } from "../api/relationships";
import { useQuery } from "@tanstack/react-query";
import { FormattedEditor } from "./FormattedEditor";
import { asHTML } from "../formattedMail";
import type { ReplyStyle } from "../replyStyle";
import { memo, useEffect, useState, useRef } from "react";
import { Send } from "lucide-react";
import { api, refreshPaths, useData } from "./shared";
import { Panel } from "./MailUtils";
export type Draft = {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  html?: string;
  threadId?: string;
  context?: {
    id?: string;
    body: string;
    from: string;
    to: string;
    cc: string;
  }[];
  sourceBody?: string;
  sourceId?: string;
};
export const empty: Draft = { to: "", cc: "", bcc: "", subject: "", body: "" };
export type Contact = { name: string; email: string };
const Suggestions = memo(function Suggestions({ google }: { google: boolean }) {
  const contacts = useQuery({
    queryKey: ["/google/contacts"],
    queryFn: () => api<Contact[]>("/google/contacts"),
    enabled: google,
    refetchInterval: false,
    staleTime: 300000,
  });
  const saved = useQuery({
    queryKey: ["/relationships"],
    queryFn: () => api<ContactRecord[]>("/relationships"),
    refetchInterval: false,
  });
  const options = new Map(
    (google ? contacts.data || [] : []).map((c) => [c.email.toLowerCase(), c]),
  );
  for (const c of saved.data || [])
    if (c.profile)
      options.set(c.email, { name: c.profile.name, email: c.email });
  return (
    <datalist id="recipients">
      {[...options.values()].map((c) => (
        <option key={c.email} value={c.email}>
          {c.name}
        </option>
      ))}
    </datalist>
  );
});
function fileIssue(files: File[]) {
  if (files.length > 3) return "Choose up to three files.";
  if (files.some((file) => !/^[a-zA-Z0-9 _.-]{1,100}$/.test(file.name)))
    return "Use filenames up to 100 characters with letters A–Z, numbers, spaces, periods, underscores or hyphens.";
  if (files.some((file) => file.size > 975000))
    return "Choose files under 975 KB each.";
  return "";
}

async function encode(file: File) {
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
  const account = useData("/session").data;
  const { context, sourceBody, sourceId, ...mail } = initial;
  const [draft, setDraft] = useState(mail);
  function edited() {
    revision.current++;
    setStatus("");
  }
  function set(next: typeof mail) {
    edited();
    setDraft(next);
  }
  const known = new Set(
    context?.flatMap((m) =>
      addresses([m.from, m.to, m.cc].join(", ")).map((x) => x.toLowerCase()),
    ),
  );
  const extra = context
    ? addresses([draft.to, draft.cc, draft.bcc].join(", ")).filter(
        (x) => !known.has(x.toLowerCase()),
      )
    : [];
  const content = draft.subject + " " + draft.body;

  const style = useData<ReplyStyle>("/reply-style");
  const [days, chooseDays] = useState<number>();
  const remindDays = days ?? style.data?.days ?? 0;
  const signature = useData<{ text: string }>("/signature");
  const [editingSignature, editSignature] = useState<string>();
  const [updating, update] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const fileError = fileIssue(files);
  const warnings = reviewWarnings(
    content,
    currentText(sourceBody ?? context?.at(-1)?.body ?? ""),
    files.length,
    extra,
  );
  const latestSource = context?.at(-1);
  if (sourceId && latestSource?.id && latestSource.id !== sourceId)
    warnings.push(
      "Newer loaded messages exist. Review them before sending this reply to an earlier message.",
    );
  const [busy, lock] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const draftId = useRef<string | undefined>(undefined);
  const key = useRef(crypto.randomUUID());
  const [repeat, interval] = useState(0),
    [copies, total] = useState(2);
  const [delay, setDelay] = useState("0");
  const [when, schedule] = useState("");
  // Match the delivery limit without reading the files on every edit.
  const encodedBytes = files.reduce(
    (sum, file) => sum + 4 * Math.ceil(file.size / 3),
    0,
  );
  const deliveryTooLarge =
    (!!files.length || !!repeat) &&
    !fileError &&
    (encodedBytes +
      new TextEncoder().encode(
        JSON.stringify({
          ...draft,
          remindDays,
          attachments: files.map(({ name }) => ({ name, data: "" })),
        }),
      ).length) *
      (repeat ? copies : 1) >
      1000000;
  const tooLong =
    draft.body.length > 100000 || (draft.html?.length || 0) > 200000;
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const attempted = useRef(-1);
  const revision = useRef(0);
  async function save() {
    if (writing.current || tooLong || busy || fileError) return;
    writing.current = true;
    setSaving(true);
    attempted.current = revision.current;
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
      if (current === revision.current)
        setStatus("Draft not saved · " + (err as Error).message);
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }
  useEffect(() => {
    // Recheck edits after a slow write. Never replay the same revision on
    // a timer, even if Gmail lost the response to a draft creation.
    if (
      busy ||
      saving ||
      attempted.current === revision.current ||
      !draft.to ||
      (!draft.subject && !draft.body)
    )
      return;
    const timer = setTimeout(() => void save(), 2400);
    return () => clearTimeout(timer);
  }, [draft, busy, files, saving]);
  function field(k: "to" | "cc" | "bcc" | "subject") {
    return (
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
    );
  }
  let deliveryStatus =
    status || "Autosaves to Gmail with a recipient and text.";
  if (fileError) deliveryStatus = "Fix attachments to save.";
  if (deliveryTooLarge)
    deliveryStatus = "Reduce the delivery size before sending.";
  if (saving) deliveryStatus = "Saving…";
  if (busy) deliveryStatus = when || Number(delay) ? "Queuing…" : "Sending…";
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
        className="mx-compose"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            tooLong ||
            busy ||
            writing.current ||
            deliveryTooLarge ||
            fileError
          )
            return;
          setError("");
          const due = when
            ? Date.parse(when)
            : Number(delay)
              ? Date.now() + Number(delay) * 60000
              : undefined;
          if ((repeat && !due) || (due && due <= Date.now())) {
            setError("Select a future time.");
            return;
          }
          const confirmPlaceholder = placeholder.test(content);
          if (
            confirmPlaceholder &&
            !confirm(
              "Unfinished placeholder. Send the bracketed or unfinished text exactly as written?",
            )
          )
            return;
          if (
            !confirm(
              [
                ...warnings,
                due
                  ? "Queue for delivery from " + new Date(due).toLocaleString()
                  : "Send now?",
                repeat
                  ? copies +
                    " sends, every " +
                    repeat * 24 +
                    " hours. Last send " +
                    new Date(
                      due! + (copies - 1) * repeat * 86400000,
                    ).toLocaleString()
                  : "",
                "To " + draft.to,
                draft.cc && "Cc " + draft.cc,
                draft.bcc && "Bcc " + draft.bcc,
                draft.subject || "(No subject)",
                remindDays
                  ? "Remind me after " + remindDays + " day(s) without a reply."
                  : "",
              ]
                .filter(Boolean)
                .join("\n"),
            )
          )
            return;
          lock(true);
          let attemptedSend = false;
          try {
            const attachments = await Promise.all(files.map(encode));
            attemptedSend = true;
            const { state } = await api("/google/send", {
              ...draft,
              confirmPlaceholder,
              key: key.current,
              repeat: repeat ? { days: repeat, count: copies } : undefined,
              remindDays,
              due,
              attachments,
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
            void refreshPaths(
              "/google/messages",
              "/outbox",
              "/engine",
              "/away",
              "/priority",
            );
            close();
          } catch (err) {
            setError(
              attemptedSend
                ? (err as Error).message +
                    " Check Sent and Outbox before retrying."
                : "Couldn’t read an attachment. Choose the files again.",
            );
            lock(false);
          }
        }}
      >
        <fieldset className="mx-compose-fields" disabled={busy} inert={busy}>
          {account?.email && (
            <small className="break-all">From {account.email}</small>
          )}
          <Suggestions google={contacts} />
          {context && addresses(draft.to).length === 1 && (
            <PersonTone
              key={draft.to}
              email={draft.to.toLowerCase().trim()}
              body={draft.body}
            />
          )}
          {warnings.length > 0 && (
            <ul role="alert">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {field("to")}
          <details className="mx-copies" open={!!(initial.cc || initial.bcc)}>
            <summary>
              Cc and Bcc{draft.cc || draft.bcc ? " · recipients added" : ""}
            </summary>
            {field("cc")}
            {field("bcc")}
          </details>
          {field("subject")}
          {draft.html !== undefined ? (
            <FormattedEditor
              html={draft.html}
              update={(body, html) => {
                set({ ...draft, body, html });
              }}
              plain={() => {
                set({ ...draft, html: undefined });
              }}
            />
          ) : (
            <>
              <div className="mx-row">
                <button
                  type="button"
                  onClick={() => set({ ...draft, html: asHTML(draft.body) })}
                >
                  Format text
                </button>
              </div>
              <textarea
                aria-label="Message"
                rows={7}
                maxLength={100000}
                value={draft.body}
                placeholder="Write a message…"
                onChange={(e) => set({ ...draft, body: e.target.value })}
              />
              <WriteLocal
                insert={(s) =>
                  set({
                    ...draft,
                    body: [draft.body, s].filter(Boolean).join("\n\n"),
                  })
                }
              />
            </>
          )}
          {tooLong && (
            <p role="alert">Shorten the message before saving or sending.</p>
          )}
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
                    await signature.refetch();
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
                    html:
                      draft.html === undefined
                        ? undefined
                        : draft.html +
                          asHTML(
                            "\n\n-- \n" +
                              (
                                editingSignature ??
                                signature.data?.text ??
                                ""
                              ).trim(),
                          ),
                    body:
                      draft.body +
                      "\n\n-- \n" +
                      (editingSignature ?? signature.data?.text)?.trim(),
                  });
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
              aria-describedby={
                fileError || deliveryTooLarge ? "mx-file-error" : undefined
              }
              aria-invalid={!!fileError || deliveryTooLarge}
              onChange={(e) => {
                edited();
                setFiles(Array.from(e.target.files || []));
              }}
            />
          </label>
          {(fileError || deliveryTooLarge) && (
            <p id="mx-file-error" role="alert">
              {fileError ||
                "Keep the message and encoded files under 1 MB across all deliveries. Shorten the message, reduce file sizes or choose fewer copies."}
            </p>
          )}
          {!!files.length && (
            <button
              type="button"
              className="mx-remove-files"
              onClick={(e) => {
                const input =
                  e.currentTarget.form?.querySelector<HTMLInputElement>(
                    'input[type="file"]',
                  );
                if (input) input.value = "";
                edited();
                setFiles([]);
              }}
            >
              Remove attachments ({files.length})
            </button>
          )}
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
          <label>
            Repeat scheduled delivery
            <select
              value={repeat}
              onChange={(e) => interval(Number(e.target.value))}
            >
              <option value={0}>Once</option>
              <option value={1}>Every 24 hours</option>
              <option value={7}>Every 7 days</option>
              <option value={14}>Every 14 days</option>
            </select>
          </label>
          {!!repeat && (
            <label>
              Total sends including the first (2–12){" "}
              <input
                type="number"
                required
                min={2}
                max={12}
                value={copies || ""}
                onChange={(e) => total(Number(e.target.value))}
              />{" "}
              Choose a future start. Fixed intervals continue even after
              replies. Pause or cancel in Outbox.
            </label>
          )}
          <label>
            Remind me if no reply
            <select
              disabled={busy}
              value={remindDays}
              onChange={(e) => chooseDays(Number(e.target.value))}
            >
              {[0, 1, 2, 3, 5, 7, 14].map((n) => (
                <option key={n} value={n}>
                  {n ? "After " + n + (n === 1 ? " day" : " days") : "Off"}
                </option>
              ))}
            </select>
          </label>
          {remindDays > 0 && (
            <small>
              After sending, track this thread in Tasks. If nobody replies, look
              in Attention Center after the next check. Mailora will never send
              a follow-up for you.
            </small>
          )}
          {(when || !!Number(delay)) && (
            <small>
              Delivery is checked during background sync. Delivery can be later
              than requested. Cancel in Outbox before processing starts.
            </small>
          )}
        </fieldset>
        <div className="mx-row mx-compose-actions">
          {error && <p role="alert">{error}</p>}
          <button
            className="btn primary"
            disabled={
              busy || tooLong || saving || !!fileError || deliveryTooLarge
            }
          >
            <Send />
            {when || Number(delay) ? "Queue delivery" : "Send"}
          </button>
          <button
            type="button"
            disabled={busy || saving || !draft.to || tooLong || !!fileError}
            onClick={save}
          >
            Save draft
          </button>
          <small role="status">{deliveryStatus}</small>
        </div>
      </form>
    </Panel>
  );
}

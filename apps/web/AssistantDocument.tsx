import { useState } from "react";
import { api, useData, client } from "./shared";

type CachedMessage = {
  id: string;
  subject: string;
  labels: string[];
  attachments?: { id: string; name: string; size: number }[];
};

export function AttachmentForm({ queued }: { queued: () => void }) {
  const [open, show] = useState(false);
  return (
    <details className="card" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>Analyze a trusted attachment locally</summary>
      {open && <DocumentPicker queued={queued} />}
    </details>
  );
}
function DocumentPicker({ queued }: { queued: () => void }) {
  const query = useData<CachedMessage[]>("/google/messages");
  const files = (query.data || [])
    .filter(
      (m) => !m.labels.some((l) => ["SPAM", "TRASH", "DRAFT"].includes(l)),
    )
    .flatMap((m) =>
      (m.attachments || [])
        .filter(
          (f) =>
            f.size > 0 &&
            f.size <= 256 * 1024 &&
            /\.(pdf|docx|png|jpe?g|md|txt|csv)$/i.test(f.name),
        )
        .map((f) => ({ m, f })),
    );
  const [busy, lock] = useState(false),
    [status, report] = useState("");
  return (
    <form
      className="grid gap-3 mt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        const file = files.find(
          ({ m, f }) => m.id + "/" + f.id === values.get("file"),
        );
        if (!file) return;
        const { m, f } = file;
        if (
          !confirm(
            "I trust " +
              f.name +
              " and approve transferring it to my paired computer for parsing.",
          )
        )
          return;
        lock(true);
        report("");
        try {
          const response = await fetch(
            "/api/google/attachment/" +
              encodeURIComponent(m.id) +
              "/" +
              encodeURIComponent(f.id),
          );
          if (!response.ok)
            throw new Error("Gmail could not retrieve the attachment.");
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.length > 256 * 1024 || !bytes.length)
            throw new Error("File is empty or exceeds 256 KiB.");
          let raw = "";
          for (let i = 0; i < bytes.length; i += 8192)
            raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
          await api("/ai/document", {
            id: m.id,
            attachment: f.id,
            content: btoa(raw),
            search: values.get("search"),
            confirmed: true,
          });
          report("Queued for the paired computer.");
          queued();
        } catch (error) {
          report((error as Error).message);
        } finally {
          lock(false);
        }
      }}
    >
      <p>
        Only choose known, trusted files. Start your companion with --documents.
        Encrypted files pass through MailOS storage until processed or expired.
        For larger documents use the offline CLI.
      </p>
      <select className="w-full" name="file" required aria-label="Attachment">
        <option value="">Select a cached attachment up to 256 KiB</option>
        {files.map(({ m, f }) => (
          <option key={m.id + "/" + f.id} value={m.id + "/" + f.id}>
            {f.name} · {m.subject}
          </option>
        ))}
      </select>
      <input
        name="search"
        placeholder="Optional phrase to find"
        aria-label="Search document"
        maxLength={80}
      />
      {!files.length && !query.isPending && (
        <p>
          {query.error?.message ||
            "No supported attachments found in cached mail."}
        </p>
      )}
      <button className="btn" disabled={!files.length || busy}>
        Analyze on companion
      </button>
      <p role="status">{status}</p>
    </form>
  );
}
export function DocumentTask({
  name,
  answer,
}: {
  name: string;
  answer: string;
}) {
  const [status, report] = useState(""),
    [busy, lock] = useState(false);
  return (
    <details>
      <summary>Create task from this report</summary>
      <form
        className="grid gap-3 mt-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          const due = String(values.get("due"));
          lock(true);
          try {
            await api("/engine", {
              kind: "task",
              title: values.get("title"),
              detail: values.get("detail"),
              due: due ? Date.parse(due) : null,
            });
            client.invalidateQueries({ queryKey: ["/engine"] });
            report("Created in Tasks");
          } catch (error) {
            report((error as Error).message);
            lock(false);
          }
        }}
      >
        <p>
          Verify the details and any deadline against the document before
          saving.
        </p>
        <input
          name="title"
          aria-label="Task title"
          maxLength={200}
          defaultValue={("Review " + name).slice(0, 200)}
          required
        />
        <textarea
          name="detail"
          aria-label="Task details"
          rows={5}
          maxLength={1000}
          defaultValue={answer.slice(0, 1000)}
        />
        <label>
          Optional deadline (local time){" "}
          <input name="due" type="datetime-local" />
        </label>
        <button disabled={busy} className="btn">
          Create task
        </button>
        <p role="status">{status}</p>
      </form>
    </details>
  );
}

import { attachmentBytes, attachmentLink, queueDocument } from "./MailDocument";
import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Paperclip, ClipboardPlus, Eye } from "lucide-react";
import { Panel } from "./MailUtils";
import { api, refresh } from "./shared";

export type Attachment = {
  id: string;
  name: string;
  type: string;
  size: number;
};
const maxBytes = 2_000_000;
function safeName(raw: string) {
  return (
    raw
      .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069/\\]/g, "_")
      .slice(-160) || "attachment"
  );
}
export function preview(type: string, bytes: Uint8Array<ArrayBuffer>) {
  if (!bytes.length || bytes.length > maxBytes)
    throw Error("Preview size limit exceeded or file is empty.");
  if (
    ["text/plain", "text/csv", "text/markdown", "application/json"].includes(
      type,
    )
  ) {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\0")) throw Error("Binary content cannot be displayed.");
    return text.slice(0, 100000);
  }
  if (
    type === "image/png" &&
    bytes.length >= 33 &&
    [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82].every(
      (b, i) => bytes[i] === b,
    )
  ) {
    const header = new DataView(bytes.buffer, bytes.byteOffset);
    const width = header.getUint32(16),
      height = header.getUint32(20);
    if (width && height && width * height <= 8000000)
      return new Blob([bytes], { type });
  }
  if (
    type === "image/jpeg" &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes.at(-2) === 0xff &&
    bytes.at(-1) === 0xd9
  ) {
    // Walk bounded JPEG metadata segments until a supported frame header.
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    let offset = 2;
    while (offset + 4 < bytes.length && bytes[offset] === 0xff) {
      const marker = bytes[offset + 1];
      const size = data.getUint16(offset + 2);
      if (size < 2 || offset + 2 + size > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 11) {
        const height = data.getUint16(offset + 5),
          width = data.getUint16(offset + 7);
        if (width && height && width * height <= 8000000)
          return new Blob([bytes], { type });
        break;
      }
      if (marker === 0xda || marker === 0xd9) break;
      offset += 2 + size;
    }
  }
  throw Error("Preview unavailable for this format or image size.");
}
function Preview({ value }: { value: Blob | string }) {
  const [invalid, setInvalid] = useState(false);
  const [url, setUrl] = useState("");
  const [query, search] = useState("");
  useEffect(() => {
    if (typeof value === "string") return;
    const src = URL.createObjectURL(value);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [value]);
  if (typeof value !== "string")
    return invalid ? (
      <p role="alert">Unable to decode this image.</p>
    ) : url ? (
      <img
        alt="Attachment preview"
        src={url}
        onError={() => setInvalid(true)}
      />
    ) : null;
  const filtered = query
    ? value
        .split("\n")
        .filter((line) => line.toLowerCase().includes(query.toLowerCase()))
        .join("\n")
    : value;
  return (
    <>
      <input
        type="search"
        aria-label="Find lines"
        placeholder="Find matching lines…"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <small> First 100,000 characters</small>
      <div className="mx-body" dir="auto">
        {filtered || "No matches"}
      </div>
    </>
  );
}
function CompanionPreview({
  message,
  file,
}: {
  message: string;
  file: Attachment;
}) {
  const queue = useMutation({
    mutationFn: () => queueDocument(message, file.id, ""),
    gcTime: 0,
  });
  const result = useMutation({
    mutationFn: async (id: string) => {
      const { jobs } = await api<{
        jobs: { id: string; state: string; answer?: string }[];
      }>("/ai");
      const job = jobs.find((j) => j.id === id);
      if (!job) throw Error("Report expired or unavailable.");
      if (job.state === "failed")
        throw Error("Local extraction failed. Check your companion.");
      return job;
    },
    gcTime: 0,
  });
  if (queue.data)
    return (
      <div>
        <p role="status">
          Queued for the paired computer. Start the companion with --documents.
          Results also appear in <a href="#AI%20Assistant">AI Assistant</a>.
        </p>
        <button
          disabled={result.isPending}
          onClick={() => result.mutate(queue.data.id)}
        >
          Check text preview
        </button>
        {result.error && <p role="alert">{result.error.message}</p>}
        {result.data && !result.data.answer && (
          <small> {result.data.state}</small>
        )}
        {result.data?.answer && (
          <Panel title="Local text report" close={() => result.reset()}>
            <div className="mx-body" dir="auto">
              {result.data.answer}
            </div>
          </Panel>
        )}
      </div>
    );
  return (
    <>
      <button
        disabled={queue.isPending}
        onClick={() => {
          if (
            confirm(
              "Only continue if you trust this attachment. Transfer " +
                safeName(file.name) +
                " through encrypted MailOS storage to your paired computer for a text report?",
            )
          )
            queue.mutate();
        }}
      >
        {queue.isPending ? "Queueing…" : "Request local text preview"}
      </button>
      {queue.error && <p role="alert">{queue.error.message}</p>}
    </>
  );
}

export default function AttachmentView({
  file,
  message,
  allowDocument = false,
}: {
  file: Attachment;
  message: string;
  allowDocument?: boolean;
}) {
  const link = attachmentLink(message, file.id);
  const name = safeName(file.name);
  const [task, edit] = useState(false);
  const view = useMutation({
    gcTime: 0,
    mutationFn: async () =>
      preview(file.type, await attachmentBytes(message, file.id, maxBytes)),
  });
  const create = useMutation({
    mutationFn: (form: FormData) =>
      api("/engine", {
        kind: "task",
        source: message,
        title: form.get("title"),
        detail: form.get("detail"),
        due: form.get("due") ? Date.parse(String(form.get("due"))) : null,
      }),
    onSuccess: () => {
      edit(false);
      void refresh();
    },
  });
  return (
    <div className="mx-row mx-entry">
      <a download={name} href={link}>
        <Paperclip />
        {name}
      </a>
      <small>{Math.ceil(file.size / 1024)} KB</small>
      {file.size > 0 &&
        file.size <= maxBytes &&
        [
          "text/plain",
          "text/csv",
          "text/markdown",
          "application/json",
          "image/png",
          "image/jpeg",
        ].includes(file.type) && (
          <button disabled={view.isPending} onClick={() => view.mutate()}>
            <Eye />
            {view.isPending ? "Loading…" : "Preview"}
          </button>
        )}
      {allowDocument &&
        file.size > 0 &&
        file.size <= 262144 &&
        /\.(pdf|docx)$/i.test(file.name) && (
          <CompanionPreview message={message} file={file} />
        )}
      <button
        onClick={() => {
          create.reset();
          edit(true);
        }}
      >
        <ClipboardPlus />
        Create task
      </button>
      {create.isSuccess && <a href="#Tasks">View tasks →</a>}
      {view.error && <p role="alert">{view.error.message}</p>}
      {view.data && (
        <Panel title={name} close={() => view.reset()}>
          <Preview value={view.data} />
        </Panel>
      )}
      {task && (
        <Panel
          title="Create attachment task"
          close={() => !create.isPending && edit(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(new FormData(e.currentTarget));
            }}
          >
            <label>
              Task title
              <input
                name="title"
                maxLength={200}
                defaultValue={"Review " + name}
                required
              />
            </label>
            <label>
              Details
              <textarea
                rows={4}
                name="detail"
                maxLength={1000}
                defaultValue={
                  "Attachment: " +
                  name +
                  "\nSource: #Smart%20Inbox?message=" +
                  encodeURIComponent(message)
                }
              />
            </label>
            <label>
              Due in device time
              <input type="datetime-local" name="due" />
            </label>
            {create.error && <p role="alert">{create.error.message}</p>}
            <button className="btn primary" disabled={create.isPending}>
              Create task
            </button>
          </form>
        </Panel>
      )}
    </div>
  );
}

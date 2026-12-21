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
  throw Error("Preview unavailable for this format or image size.");
}
function Preview({ value }: { value: Blob | string }) {
  const [url, setUrl] = useState("");
  const [query, search] = useState("");
  useEffect(() => {
    if (typeof value === "string") return;
    const src = URL.createObjectURL(value);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [value]);
  if (typeof value !== "string")
    return url ? <img alt="Attachment preview" src={url} /> : null;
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
export default function AttachmentView({
  file,
  message,
}: {
  file: Attachment;
  message: string;
}) {
  const link =
    "/api/google/attachment/" +
    encodeURIComponent(message) +
    "/" +
    encodeURIComponent(file.id);
  const name = safeName(file.name);
  const [task, edit] = useState(false);
  const view = useMutation({
    mutationFn: async () => {
      const response = await fetch(link, { redirect: "error" });
      if (
        !response.ok ||
        response.headers.get("Content-Type") !== "application/octet-stream"
      )
        throw Error("Attachment unavailable.");
      return preview(file.type, new Uint8Array(await response.arrayBuffer()));
    },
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
        ].includes(file.type) && (
          <button disabled={view.isPending} onClick={() => view.mutate()}>
            <Eye />
            {view.isPending ? "Loading…" : "Preview"}
          </button>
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

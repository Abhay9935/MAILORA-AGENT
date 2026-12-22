import { useMemo, useState } from "react";
import AttachmentView, { type Attachment } from "./MailAttachment";

type Source = {
  id: string;
  from: string;
  subject: string;
  labels: string[];
  date: number;
  attachments: Attachment[];
};
const categories = ["PDF", "Office", "Image", "Text", "Other"] as const;
function kind(file: Attachment) {
  if (file.type === "application/pdf") return "PDF";
  if (file.type.startsWith("image/")) return "Image";
  if (file.type.startsWith("text/") || file.type === "application/json")
    return "Text";
  if (/^application\/(?:msword|vnd\.(?:ms-|openxmlformats-))/.test(file.type))
    return "Office";
  return "Other";
}

// Work from the loaded metadata. No document or network access on filter,
// category changes, duplicate checks, or invoice/receipt hints.
export function indexFiles(messages: Source[]) {
  const counts = new Map<string, number>();
  const entries = messages
    .filter(
      (m) =>
        !m.labels.some((label) => ["DRAFT", "SPAM", "TRASH"].includes(label)),
    )
    .flatMap((message) =>
      message.attachments.map((file) => {
        const name = file.name.trim().toLowerCase();
        const key = JSON.stringify([name, file.size]);
        counts.set(key, (counts.get(key) || 0) + 1);
        const clue = [name, message.subject].join(" ").replace(/[_-]/g, " ");
        return {
          message,
          file,
          key,
          category: kind(file),
          invoice: /\binvoices?\b/i.test(clue),
          receipt: /\breceipts?\b/i.test(clue),
        };
      }),
    );
  return entries.map((item) => ({
    ...item,
    duplicate: item.file.size > 0 && (counts.get(item.key) || 0) > 1,
  }));
}

export default function MailLibrary({
  messages,
  read,
}: {
  messages: Source[];
  read: (id: string) => void;
}) {
  const [term, search] = useState("");
  const [filter, choose] = useState("");
  const [count, show] = useState(20);
  const files = useMemo(() => indexFiles(messages), [messages]);
  const query = term.trim().toLowerCase();
  const matching = files.filter(
    ({ message, file, category, invoice, receipt, duplicate }) =>
      (!filter ||
        filter === category ||
        (filter === "Invoices" && invoice) ||
        (filter === "Receipts" && receipt) ||
        (filter === "Possible duplicates" && duplicate)) &&
      [file.name, message.subject, message.from].some((value) =>
        value.toLowerCase().includes(query),
      ),
  );
  return (
    <section className="mx-reader">
      <h2>Attachments</h2>
      <p>
        From loaded primary mail, excluding spam, trash and drafts. Billing
        hints use filenames and subjects. Possible duplicates share a filename
        and size. Check each file before opening it.
      </p>
      <div className="mx-row">
        <input
          className="mx-search"
          type="search"
          aria-label="Find attachments"
          placeholder="Filename, sender or subject"
          value={term}
          onChange={(e) => {
            search(e.target.value);
            show(20);
          }}
        />
        <select
          aria-label="Filter attachments"
          value={filter}
          onChange={(e) => {
            choose(e.target.value);
            show(20);
          }}
        >
          <option value="">All formats</option>
          {[...categories, "Invoices", "Receipts", "Possible duplicates"].map(
            (label) => (
              <option key={label}>{label}</option>
            ),
          )}
        </select>
      </div>
      <p role="status">
        {matching.length
          ? matching.length + " matching files"
          : "No matching files in the loaded messages."}
      </p>
      {matching
        .slice(0, count)
        .map(({ file, message, category, invoice, receipt, duplicate }) => (
          <article
            key={JSON.stringify([message.id, file.id])}
            className="mx-file"
          >
            <small>
              {[
                category,
                invoice && "Invoice hint",
                receipt && "Receipt hint",
                duplicate && "Possible duplicate",
                new Date(message.date).toLocaleDateString(),
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            <div>{message.from}</div>
            <button onClick={() => read(message.id)}>
              Open message · {message.subject || "Untitled"}
            </button>
            <AttachmentView allowDocument file={file} message={message.id} />
          </article>
        ))}
      {count < matching.length && (
        <button onClick={() => show(count + 20)}>Show more files</button>
      )}
    </section>
  );
}

import { useState } from "react";
import { api } from "./shared";
export type Reply = {
  to: string;
  subject: string;
  threadId?: string;
  excerpt: string;
};
export function DraftReview({
  reply,
  answer,
}: {
  reply: Reply;
  answer: string;
}) {
  const [body, edit] = useState(answer);
  const [busy, lock] = useState(false);
  const [status, report] = useState("");
  const [id, setId] = useState<string>();
  return (
    <form
      data-unsaved-draft={
        busy ||
        status === "Unsaved changes" ||
        (body !== answer && !status.startsWith("Saved"))
      }
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          !confirm(
            "Save this text to Gmail drafts for " +
              reply.to +
              "? No email will be sent.",
          )
        )
          return;
        lock(true);
        try {
          const result = await api("/google/draft", {
            to: reply.to,
            subject: reply.subject,
            threadId: reply.threadId,
            body,
            draftId: id,
          });
          setId(result.id);
          report("Saved to Gmail drafts.");
        } catch (error) {
          report((error as Error).message);
        } finally {
          lock(false);
        }
      }}
    >
      <h3>Review reply to {reply.to}</h3>
      <p>{reply.subject}</p>
      <blockquote className="border-l-2 pl-3 whitespace-pre-wrap">
        {reply.excerpt}
      </blockquote>
      <textarea
        aria-label="Reply draft"
        rows={7}
        disabled={busy}
        required
        maxLength={6000}
        value={body}
        onChange={(e) => {
          edit(e.target.value);
          report("Unsaved changes");
        }}
      />
      <p>
        Check sender identity and wording. Edits stay on this page until saved
        to Gmail.
      </p>
      <div>
        <button className="btn primary" disabled={busy || !body.trim()}>
          {id ? "Update Gmail draft" : "Save to Gmail drafts"}
        </button>
      </div>
      <p role="status">{status}</p>
    </form>
  );
}

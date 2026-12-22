import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { MailTemplate } from "../api/googleTools";
import { api } from "./shared";

type Content = Pick<MailTemplate, "body" | "subject" | "rich">;
const path = "/google/templates";
export function MailTemplates({
  content,
  insert,
  disabled,
}: {
  content: Content;
  insert: (value: Content) => void;
  disabled: boolean;
}) {
  const [expanded, expand] = useState(false);
  const [name, setName] = useState("");
  const items = useQuery({
    queryKey: [path],
    queryFn: () => api<MailTemplate[]>(path),
    enabled: expanded,
    refetchInterval: false,
  });
  const change = useMutation({
    mutationFn: (input: (Content & { name: string }) | { remove: string }) =>
      api(path, input),
    onSuccess: async (_, input) => {
      if ("name" in input) setName("");
      await items.refetch();
    },
  });
  const busy = disabled || change.isPending;
  return (
    <details
      onToggle={(e) => expand(e.currentTarget.open)}
      onChange={(e) => e.stopPropagation()}
    >
      <summary>Message templates</summary>
      <p>
        Save the current subject and message in your encrypted workspace.
        Recipients and files stay out of templates. Check for private details
        before saving.
      </p>
      <div className="mx-row">
        <label>
          Template name
          <input
            maxLength={64}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          />
        </label>
        <button
          type="button"
          disabled={
            busy ||
            !name.trim() ||
            !content.body.trim() ||
            content.body.length > 8000
          }
          onClick={() => change.mutate({ ...content, name })}
        >
          Save template
        </button>
      </div>
      {content.body.length > 8000 && (
        <p>Templates accept up to 8,000 characters.</p>
      )}
      {items.isPending && <p>Loading templates…</p>}
      {items.data?.length === 0 && <p>No templates saved yet.</p>}
      {items.data?.map((item) => (
        <details key={item.id}>
          <summary>{item.name}</summary>
          <strong>{item.subject}</strong>
          <div className="mx-body">{item.body}</div>
          <div className="mx-row">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (
                  (content.body || content.subject) &&
                  !confirm(
                    "Replace the subject and message? Recipients and files will stay unchanged.",
                  )
                )
                  return;
                insert({
                  body: item.body,
                  subject: item.subject,
                  rich: item.rich,
                });
              }}
            >
              Use template
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                confirm("Remove this saved template?") &&
                change.mutate({ remove: item.id })
              }
            >
              Remove template
            </button>
          </div>
        </details>
      ))}
      {(items.error || change.error) && (
        <p role="alert">{(items.error || change.error)?.message}</p>
      )}
    </details>
  );
}

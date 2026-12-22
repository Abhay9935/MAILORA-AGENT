import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api, refresh, useData } from "./shared";
export default function Cleanup() {
  const { data, error } = useData("/cleanup");
  const [daily, setDaily] = useState(false);
  const [preview, show] = useState<{
    key: string;
    rows: { id: string; subject: string; from: string }[];
  }>();
  const [notice, say] = useState("");
  const action = useMutation({
    mutationFn: async (name: string) => {
      say("");
      const result = await api("/cleanup/" + name, {
        key: preview?.key,
        daily,
        at: data?.at,
      });
      show(name === "preview" ? result : undefined);
      if (name === "apply") say("Archived " + result.count + " messages.");
      if (name === "undo")
        say("Restored the last batch and stopped daily cleanup.");
      await refresh();
    },
  });
  return (
    <section className="card">
      <h2>Inbox cleanup</h2>
      <p>
        Archive up to five read promotions older than 30 days. Skip starred,
        important and snoozed mail. Nothing is deleted. Only the last batch can
        be undone here.
      </p>
      <fieldset disabled={action.isPending}>
        {data?.due ? (
          <button className="btn" onClick={() => action.mutate("stop")}>
            Stop daily cleanup
          </button>
        ) : (
          <button className="btn" onClick={() => action.mutate("preview")}>
            Preview cleanup
          </button>
        )}
        {!!data?.count && (
          <button className="btn" onClick={() => action.mutate("undo")}>
            Undo last batch ({data.count}) and stop
          </button>
        )}
        {preview && !data?.due && (
          <>
            {preview.rows.length === 0 && <p>No matches right now.</p>}
            {preview.rows.map((row) => (
              <p className="break-all" key={row.id}>
                {row.from} · {row.subject}
              </p>
            ))}
            <label className="block">
              <input
                type="checkbox"
                checked={daily}
                onChange={(e) => setDaily(e.target.checked)}
              />{" "}
              Automatically archive future matches once a day without another
              preview
            </label>
            <button
              disabled={!daily && !preview.rows.length}
              className="btn"
              onClick={() => {
                if (
                  confirm(
                    daily
                      ? "Archive the preview and enable daily cleanup?"
                      : "Archive these messages in Gmail?",
                  )
                )
                  action.mutate("apply");
              }}
            >
              {daily ? "Confirm daily cleanup" : "Archive preview"}
            </button>
          </>
        )}
      </fieldset>
      {notice && <p role="status">{notice}</p>}
      {(error || action.error) && (
        <p role="alert">{(error || action.error)?.message}</p>
      )}
    </section>
  );
}

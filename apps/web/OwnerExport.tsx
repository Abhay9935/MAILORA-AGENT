import { useState } from "react";
import { api } from "./shared";
const labels = {
  settings: "Saved settings",
  modes: "Operating modes",
  people: "Contact profiles",
  memory: "Unexpired AI preferences",
  items: "Tasks, rules and workflows",
  subscriptions: "Subscription preferences",
  templates: "Email templates",
  offlineDraft: "Synced offline drafts",
};
type Section = keyof typeof labels;
export function OwnerExport() {
  const [section, choose] = useState<Section>("settings");
  const [after, cursor] = useState("");
  const [page, show] = useState<{ records: unknown[]; next: string | null }>();
  const [busy, working] = useState(false);
  const [error, failed] = useState(false);
  async function load() {
    working(true);
    failed(false);
    try {
      show(await api("/export", { section, after }));
    } catch {
      failed(true);
    } finally {
      working(false);
    }
  }
  const json =
    page && JSON.stringify({ section, records: page.records }, null, 2);
  function download() {
    if (!json) return;
    const url = URL.createObjectURL(
      new Blob([json], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "mailos-" + section + "-" + Date.now() + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return (
    <section className="card">
      <h2>Export workspace data</h2>
      <p>
        Review up to 40 saved records at a time. Each JSON file is unencrypted.
        Store it securely. Provider mail, attachments, credentials and unsynced
        device data are excluded.
      </p>
      <div className="row">
        <select
          aria-label="Export section"
          value={section}
          disabled={busy}
          onChange={(e) => {
            choose(e.target.value as Section);
            cursor("");
            show(undefined);
            failed(false);
          }}
        >
          {Object.entries(labels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <button className="btn" disabled={busy} onClick={() => void load()}>
          {busy ? "Preparing…" : "Preview export"}
        </button>
      </div>
      {error && (
        <p role="alert">
          Cannot prepare this export. Check your connection and retry.
        </p>
      )}
      {page && (
        <>
          <p role="status">{page.records.length} records on this page</p>
          <pre
            tabIndex={0}
            className="max-h-64 overflow-auto whitespace-pre-wrap wrap-anywhere"
          >
            {json}
          </pre>
          <div className="row">
            <button
              className="btn"
              disabled={busy || !page.records.length}
              onClick={download}
            >
              Download this page
            </button>
            {page.next && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => {
                  cursor(page.next!);
                  show(undefined);
                }}
              >
                Next page
              </button>
            )}
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                cursor("");
                show(undefined);
              }}
            >
              Close preview
            </button>
          </div>
        </>
      )}
    </section>
  );
}

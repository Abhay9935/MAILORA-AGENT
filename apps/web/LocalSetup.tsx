import { useState } from "react";
import { loadLocal, loaded, unload } from "./localModels";
export default function LocalSetup({ changed }: { changed: () => void }) {
  const [busy, set] = useState(false);
  const [note, say] = useState("");
  return (
    <details>
      <summary>Use your own local model</summary>
      <p>
        Optional, for desktop browsers with WebAssembly. Choose a trusted single
        GGUF file under 1.5 GB. It stays on this device until you unload or
        reload. Large files can slow the browser.{" "}
        <a href="/wllama-license.txt">Wllama license</a>
      </p>
      {["Chat model", "Text embedding model for inbox search"].map(
        (label, i) => (
          <label key={label} className="block">
            {label}{" "}
            {i ? loaded().vector && "· Ready" : loaded().chat && "· Ready"}
            <input
              type="file"
              accept=".gguf"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                set(true);
                say("Loading…");
                try {
                  await loadLocal(file, !!i);
                  changed();
                  say("Model loaded.");
                } catch (err) {
                  say((err as Error).message);
                } finally {
                  set(false);
                }
              }}
            />
          </label>
        ),
      )}
      <button
        className="btn"
        type="button"
        disabled={busy}
        onClick={async () => {
          await unload();
          changed();
          say("Models unloaded.");
        }}
      >
        Unload models
      </button>
      <p role="status">{note}</p>
    </details>
  );
}

import { useState } from "react";
import { saveOffline, eraseOffline, type Letter } from "./store";
export function Offline({ mail }: { mail: Letter[] }) {
  const [note, say] = useState(""),
    [busy, set] = useState(false);
  return (
    <details className="my-2 text-sm">
      <summary>Offline reading</summary>
      <section className="card grid gap-2">
        <p>
          On a private device, save up to 30 recent inbox messages, first 5,000
          characters each. This replaces the previous copy in this browser. No
          attachments. Signing out here clears the copy. Use a separate
          passphrase you can remember.
        </p>
        <form
          className="row"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const pass = String(new FormData(form).get("pass"));
            const download = new FormData(form).has("download");
            form.reset();
            set(true);
            try {
              say(
                "Saved " +
                  (await saveOffline(mail, pass, download)) +
                  " messages. Reopen Mailora offline to read them.",
              );
            } catch {
              say(
                "Could not save. Check your inbox and browser storage, then reload while online.",
              );
            } finally {
              set(false);
            }
          }}
        >
          <input
            aria-label="Offline passphrase"
            name="pass"
            placeholder="At least 14 characters"
            type="password"
            minLength={14}
            autoComplete="new-password"
            required
          />
          <label>
            <input type="checkbox" name="download" /> Also download an encrypted
            file for Mailora Reader (mobile prototype). Delete the file
            separately after use.
          </label>
          <button disabled={busy || !mail.length}>Save encrypted copy</button>
        </form>
        <a href="/reader">Open offline reader</a>
        <button
          disabled={busy}
          onClick={() => {
            eraseOffline();
            say("Offline copy removed.");
          }}
        >
          Remove offline copy
        </button>
        <p role="status">{note}</p>
      </section>
    </details>
  );
}

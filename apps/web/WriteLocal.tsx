import { useState } from "react";
import { generate } from "./device";
import { placeholder } from "../draftChecks";
import { useData } from "./shared";

const languages = {
  English: ["Hello,", "Thank you for your message.", "Regards,"],
  Hindi: ["नमस्ते,", "आपके संदेश के लिए धन्यवाद।", "सादर,"],
  Hinglish: ["Namaste,", "Aapke message ke liye dhanyavaad.", "Dhanyavaad,"],
  Spanish: ["Hola,", "Gracias por su mensaje.", "Saludos,"],
  French: ["Bonjour,", "Merci pour votre message.", "Cordialement,"],
  German: ["Guten Tag,", "Vielen Dank für Ihre Nachricht.", "Viele Grüße"],
  Portuguese: ["Olá,", "Agradeço a sua mensagem.", "Atenciosamente,"],
  Italian: ["Buongiorno,", "Grazie per il messaggio.", "Cordiali saluti,"],
  Japanese: [
    "こんにちは。",
    "ご連絡ありがとうございます。",
    "よろしくお願いいたします。",
  ],
  Arabic: ["مرحباً،", "شكراً على رسالتك.", "مع التحية،"],
  Bengali: ["নমস্কার,", "আপনার বার্তার জন্য ধন্যবাদ।", "শুভেচ্ছান্তে,"],
  Marathi: ["नमस्कार,", "आपल्या संदेशाबद्दल धन्यवाद.", "सादर,"],
};
type Language = keyof typeof languages;
export function usableSuggestion(text: string, notes: string) {
  const tokens = (s: string) =>
    s
      .match(/[\p{N}]+(?:[.,:/-][\p{N}]+)*|[$€₹£¥%]/gu)
      ?.sort()
      .join("|") || "";
  return (
    !!text.trim() &&
    text.length <= 2400 &&
    !placeholder.test(notes) &&
    !placeholder.test(text) &&
    tokens(text) === tokens(notes) &&
    !/(?:https?:|www\.|@|[<>]|[\u202a-\u202e\u2066-\u2069]|^(?:bcc|cc|to|subject):)/im.test(
      text,
    )
  );
}
export function WriteLocal({ insert }: { insert: (body: string) => void }) {
  const [lang, choose] = useState<Language>("English");
  const [notes, edit] = useState("");
  const [preview, set] = useState("");
  const [label, status] = useState("");
  const [busy, lock] = useState(false);
  const settings = useData("/settings");
  function reset() {
    set("");
    status("");
  }
  async function write() {
    lock(true);
    reset();
    try {
      const result =
        notes.trim() &&
        !settings.data?.paused &&
        settings.data &&
        !placeholder.test(notes)
          ? await generate(
              "Compose a short professional email in " +
                lang +
                " using only the writer's notes. Return only the body. Preserve all numbers. Never add names, promises, deadlines, links, subject lines or recipients.",
              notes.trim(),
            ).catch(() => null)
          : null;
      if (result && usableSuggestion(result, notes)) {
        set(result);
        status(
          "On-device AI draft. Check language, facts, names and dates before using.",
        );
      } else {
        const [hello, thanks, bye] = languages[lang];
        set([hello, notes.trim() || thanks, bye].join("\n\n"));
        status(
          "Template only. Your notes stay in their original language. AI needs completed notes and a compatible active model with a usable result.",
        );
      }
    } finally {
      lock(false);
    }
  }
  return (
    <details>
      <summary>Write in another language</summary>
      <p>
        Use your own notes. Your device’s model may support only some languages.
        No cloud AI.
      </p>
      <label>
        Draft language{" "}
        <select
          disabled={busy}
          value={lang}
          onChange={(e) => {
            choose(e.target.value as Language);
            reset();
          }}
        >
          {Object.keys(languages).map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </label>
      <label>
        My points
        <textarea
          disabled={busy}
          rows={3}
          maxLength={1000}
          value={notes}
          onChange={(e) => {
            edit(e.target.value);
            reset();
          }}
        />
      </label>
      <button type="button" disabled={busy} onClick={write}>
        {busy
          ? "Writing…"
          : notes.trim()
            ? "Generate draft"
            : "Preview template"}
      </button>
      <p role="status">{label}</p>
      {preview && (
        <>
          <p dir="auto" className="whitespace-pre-wrap break-words">
            {preview}
          </p>
          <button
            type="button"
            onClick={() => {
              insert(preview);
              reset();
            }}
          >
            Append to message
          </button>
        </>
      )}
    </details>
  );
}

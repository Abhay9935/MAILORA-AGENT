import { useState } from "react";
import { api, useData } from "./shared";
import { tones, inferStyle } from "../replyStyle";
import type { ToneProfile } from "../draftChecks";
export function PersonTone({ email, body }: { email?: string; body?: string }) {
  const query = useData<ToneProfile[]>("/contact-tones");
  const [edit, set] = useState<ToneProfile>();
  const [note, status] = useState("");
  const contact = email || edit?.email || "";
  const old = query.data?.find((x) => x.email === contact);
  const value =
    edit?.email === contact
      ? edit
      : old || {
          email: contact,
          greeting: "",
          closing: "",
          tone: "Formal" as const,
        };
  async function run(action: string) {
    try {
      if (action === "learn") {
        const { count, ...style } = await api("/contact-tones/suggest", {
          email: contact,
        });
        if (count < 3)
          return status(
            "Fewer than three recent sent messages. Choose a style manually.",
          );
        set({ ...style, email: contact });
        status(
          "Based on " + count + " recent sent messages. Review before saving.",
        );
        return;
      }
      if (action === "edit" && body) {
        const style = inferStyle([body]);
        const greeting =
          body.trim().match(/^(Hi|Dear|Hello|Hey|Good morning)\b/i)?.[1] || "";
        const closing =
          body
            .trim()
            .match(
              /^(best|regards|thanks|cheers|kind regards|sincerely|best regards)[,!]?$/im,
            )?.[1] || "";
        set({
          email: contact,
          greeting,
          closing,
          tone: /Dear|regards|sincerely/i.test(greeting + closing)
            ? "Formal"
            : style.tone,
        });
        status("Based on this draft only. Check these phrases before saving.");
        return;
      }
      await api("/contact-tones", { ...value, remove: action === "delete" });
      set(undefined);
      await query.refetch();
      status(action === "delete" ? "Style deleted." : "Contact style saved.");
    } catch (e) {
      status((e as Error).message);
    }
  }
  return (
    <details className="my-3">
      <summary>Contact reply styles</summary>
      <p>
        Save phrases and tone for one address. Disconnecting Gmail removes these
        styles.
      </p>
      {!email &&
        query.data?.map((x) => (
          <button
            type="button"
            key={x.email}
            className="btn"
            onClick={() => set(x)}
          >
            {x.email}
          </button>
        ))}
      {!email && !query.data?.length && (
        <p>Open a reply in Compose to create a style.</p>
      )}
      {contact && (
        <div className="grid gap-2" key={contact}>
          <strong>{contact}</strong>
          {body && (
            <button type="button" onClick={() => run("edit")}>
              Suggest from my edited draft
            </button>
          )}
          <button type="button" onClick={() => run("learn")}>
            Suggest from sent mail to this address
          </button>
          {(["greeting", "closing"] as const).map((k) => (
            <label key={k}>
              Contact {k}
              <input
                maxLength={60}
                value={value[k]}
                onChange={(e) => set({ ...value, [k]: e.target.value })}
              />
            </label>
          ))}
          <label>
            Contact tone
            <select
              value={value.tone}
              onChange={(e) =>
                set({ ...value, tone: e.target.value as ToneProfile["tone"] })
              }
            >
              {tones.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <button type="button" className="btn" onClick={() => run("save")}>
            Save contact style
          </button>
          {old && (
            <button type="button" onClick={() => run("delete")}>
              Delete contact style
            </button>
          )}
        </div>
      )}
      <p role="status">{note}</p>
    </details>
  );
}

import { useState, useEffect, useRef } from "react";
import {
  ArrowUp,
  Mic,
  Monitor,
  Pencil,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import { api, client, useData } from "./shared";

type Memory = {
  id: string;
  text: string;
  at?: number;
  contact?: string;
  version?: string;
  expires?: number;
  feedback?: string;
};
import { DraftReview, type Reply } from "./AssistantDraft";
import { AttachmentForm, DocumentTask } from "./AssistantDocument";
type Job = {
  documentName?: string;
  reply?: Reply;
  id: string;
  state: string;
  question: string;
  answer?: string;
  sources: { id: string; subject: string }[];
};
type State = {
  paired: boolean;
  online: boolean;
  cloud: boolean;
  used: number;
  limit: number;
  jobs: Job[];
};

function MemoryView() {
  const query = useData<Memory[]>("/memory");
  const [search, filter] = useState("");
  const [text, edit] = useState("");
  const [contact, scope] = useState("");
  const [expires, expire] = useState("");
  const [version, revision] = useState<string>();
  const [id, select] = useState<string>();
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  function reset() {
    edit("");
    select(undefined);
    scope("");
    expire("");
    revision(undefined);
  }
  async function save(value: { id?: string; text?: string }) {
    lock(true);
    fail("");
    try {
      await api("/memory", {
        ...value,
        version: value.id === id ? version : undefined,
        ...(value.text
          ? {
              contact: contact.trim() || undefined,
              expires: expires ? Date.parse(expires + "T23:59:59Z") : undefined,
              confirmed: true,
            }
          : {}),
      });
      if (value.id) client.removeQueries({ queryKey: ["/ai"] });
      reset();
      await query.refetch();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const entries = query.data || [];
  return (
    <div className="grid gap-5 max-w-4xl">
      <form
        className="card grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (
            (!id && confirm("Approve this guidance for assistant use?")) ||
            (id &&
              confirm(
                "Save changes and clear assistant history and pending requests?",
              ))
          )
            save({ id, text });
        }}
      >
        <h2>{id ? "Edit preference" : "Communication preferences"}</h2>
        <p>
          Write your own guidance. The assistant can use the first 180
          characters of each of your eight newest entries. Keep credentials and
          confidential information out of memory. Editing or deleting clears
          assistant history and cancels pending requests.
        </p>
        <div className="flex flex-wrap gap-4">
          <label>
            Apply to one sender
            <br />
            <input
              type="email"
              value={contact}
              placeholder="All senders"
              onChange={(e) => scope(e.target.value)}
            />
          </label>
          <label>
            Expire at end of day (UTC)
            <br />
            <input
              type="date"
              value={expires}
              onChange={(e) => expire(e.target.value)}
            />
          </label>
        </div>
        <textarea
          aria-label="Preference"
          placeholder="For professors, use a formal greeting and a short closing."
          required
          maxLength={500}
          value={text}
          onChange={(e) => edit(e.target.value)}
        />
        <div className="flex gap-2">
          <button className="btn primary" disabled={busy || !text.trim()}>
            Save preference
          </button>
          {id && (
            <button className="btn" type="button" onClick={reset}>
              Cancel
            </button>
          )}
        </div>
      </form>
      {(query.error || error) && (
        <p role="alert">{error || query.error?.message}</p>
      )}
      {entries.length > 0 && (
        <div className="flex flex-wrap items-center gap-4">
          <input
            type="search"
            aria-label="Search preferences"
            placeholder="Search preferences"
            value={search}
            onChange={(e) => filter(e.target.value)}
          />
          <a
            download="mailos-preferences.json"
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(entries, null, 2))
            }
          >
            Export JSON
          </a>
        </div>
      )}
      {entries
        .filter((m) =>
          (m.text + " " + (m.contact || ""))
            .toLowerCase()
            .includes(search.toLowerCase()),
        )
        .map((m) => (
          <article className="card flex items-center gap-3" key={m.id}>
            <div className="flex-1 min-w-0 break-words">
              <small>
                {m.feedback ? "Approved feedback" : "Added by you"} ·{" "}
                {m.contact || "All senders"}{" "}
                {m.expires &&
                  " · Expires " +
                    new Date(m.expires).toISOString().slice(0, 10)}{" "}
                {m.at && " · " + new Date(m.at).toLocaleString()}
              </small>
              <div>{m.text}</div>
            </div>
            <button
              className="btn"
              aria-label="Edit preference"
              onClick={() => {
                scope(m.contact || "");
                expire(
                  m.expires
                    ? new Date(m.expires).toISOString().slice(0, 10)
                    : "",
                );
                revision(m.version);
                edit(m.text);
                select(m.id);
              }}
            >
              <Pencil size={16} />
            </button>
            <button
              className="btn"
              disabled={busy}
              aria-label="Delete preference"
              onClick={() =>
                confirm(
                  "Delete this preference and clear assistant history and pending requests?",
                ) && save({ id: m.id })
              }
            >
              <Trash2 size={16} />
            </button>
          </article>
        ))}
    </div>
  );
}

const Recognition =
  (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
function Chat() {
  const query = useData<State>("/ai");
  const settings = useData<{ cloudAI: boolean }>("/settings");
  const data = query.data;
  const [question, write] = useState(
    () => sessionStorage.getItem("mailosQuestion") || "",
  );
  const [target, setTarget] = useState<{ id: string; subject: string }>();
  const [mode, choose] = useState("rules");
  const [consent, agree] = useState(false);
  const [code, display] = useState("");
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const [listening, listen] = useState(false);
  const recognizer = useRef<any>(null);
  const cloud = mode === "cloud" || mode === "hybrid";
  useEffect(() => {
    sessionStorage.removeItem("mailosQuestion");
    return () => {
      recognizer.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => display(""), 300000);
    return () => clearTimeout(timer);
  }, [code]);
  useEffect(() => {
    if (!data?.jobs.some((j) => ["queued", "running"].includes(j.state)))
      return;
    const timer = setInterval(() => query.refetch(), 10000);
    return () => clearInterval(timer);
  }, [data]);
  async function submit(action: string) {
    lock(true);
    fail("");
    try {
      const result = await api(
        "/ai/" + action,
        action === "ask"
          ? { question, mode, consent: cloud && consent, replyTo: target?.id }
          : {},
      );
      if (action === "ask") {
        setTarget(undefined);
        write("");
        agree(false);
      }
      if (action === "pair" || action === "revoke") display(result.code || "");
      await query.refetch();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function dictate() {
    if (listening) {
      recognizer.current.stop();
      return;
    }
    try {
      const r = (recognizer.current = new Recognition());
      r.processLocally = true;
      r.onresult = (e: any) =>
        write((old: string) =>
          (old + " " + e.results[0][0].transcript).trim().slice(0, 1200),
        );
      r.onerror = () =>
        fail(
          "Local dictation unavailable. Check microphone access and installed language packs.",
        );
      r.onend = () => listen(false);
      r.start();
      listen(true);
    } catch {
      fail("Local dictation unavailable.");
    }
  }
  function read(text: string) {
    const voice = speechSynthesis
      .getVoices()
      .find(
        (v) =>
          v.localService && v.lang.startsWith(navigator.language.split("-")[0]),
      );
    if (!voice) {
      fail("No local speech voice for your browser language.");
      return;
    }
    speechSynthesis.cancel();
    const output = new SpeechSynthesisUtterance(text);
    output.voice = voice;
    speechSynthesis.speak(output);
  }
  return (
    <div className="grid gap-5 max-w-4xl">
      <form
        className="card grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit("ask");
        }}
      >
        <h2 className="flex items-center gap-3">
          <Sparkles color="var(--accent)" size={20} />
          Ask your inbox
        </h2>
        <p>
          Search the latest 100 cached messages. Review the sources before using
          a draft or recommendation. The assistant cannot send mail.
        </p>
        {!target && (
          <div className="row">
            {[
              "Daily briefing",
              "Show pending commitments",
              "What deadlines do I have tomorrow?",
              "Which clients have not responded?",
            ].map((q) => (
              <button
                key={q}
                type="button"
                className="btn"
                onClick={() => {
                  write(q);
                  choose("rules");
                  agree(false);
                }}
              >
                {q}
              </button>
            ))}
          </div>
        )}
        {target && (
          <div className="flex justify-between gap-2 items-center">
            <strong>Draft reply · {target.subject}</strong>
            <button
              className="btn"
              type="button"
              onClick={() => {
                setTarget(undefined);
                write("");
                agree(false);
              }}
            >
              Cancel reply
            </button>
          </div>
        )}
        <textarea
          required
          rows={3}
          placeholder="Summarize unread messages…"
          aria-label="Question"
          maxLength={1200}
          value={question}
          onChange={(e) => write(e.target.value)}
        />
        <div className="flex flex-wrap gap-3">
          <select
            aria-label="Processing mode"
            value={mode}
            onChange={(e) => {
              choose(e.target.value);
              agree(false);
            }}
          >
            <option value="rules">
              {target ? "Acknowledgment template" : "Excerpts only"}
            </option>
            {data?.paired && (
              <>
                <option value="local">Local Ollama</option>
                {!target && (
                  <option value="semantic">Local semantic search</option>
                )}
              </>
            )}
            {data?.cloud && settings.data?.cloudAI && (
              <>
                <option value="cloud">Workers AI</option>
                <option value="hybrid">Hybrid</option>
              </>
            )}
          </select>
          {Recognition && "processLocally" in Recognition.prototype && (
            <button className="btn" type="button" onClick={dictate}>
              <Mic size={16} />
              {listening ? "Stop" : "Dictate locally"}
            </button>
          )}
          <button
            className="btn primary ml-auto"
            disabled={!data || busy || !question.trim() || (cloud && !consent)}
          >
            <ArrowUp size={17} />
            {busy ? "Working…" : target ? "Draft reply" : "Ask"}
          </button>
        </div>
        {mode === "semantic" && (
          <p>
            Rank up to 24 recent subjects and excerpts on your paired computer.
            Install nomic-embed-text there first.
          </p>
        )}
        {cloud && (
          <label>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => agree(e.target.checked)}
            />
            Allow Workers AI to process this question, up to five email excerpts
            with senders, dates and subjects, and eight preference snippets for
            this request.
          </label>
        )}
      </form>
      {(error || query.error) && (
        <p role="alert">{error || query.error?.message}</p>
      )}
      {data && (
        <details className="card">
          <summary>
            <Monitor size={17} className="inline mx-2" />
            Local companion ·{" "}
            {data.online ? "Online" : data.paired ? "Offline" : "Not paired"} ·
            Cloud{" "}
            {data.cloud
              ? data.used + " / " + data.limit + " attempts today"
              : "unconfigured"}
          </summary>
          <p className="my-3">
            Follow docs/ai.md on your trusted computer. Pairing a new device
            replaces the previous one and grants access to pending requests.
          </p>
          <button
            className="btn mr-3"
            disabled={busy}
            onClick={() => submit("pair")}
          >
            Generate pairing code
          </button>
          {(data.paired || code) && (
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                confirm("Revoke the companion and cancel pending requests?") &&
                submit("revoke")
              }
            >
              Revoke
            </button>
          )}
          {code && (
            <div className="mt-3 break-all">
              <p>Use once within five minutes</p>
              <code>{code}</code>
            </div>
          )}
        </details>
      )}
      {data?.paired && <AttachmentForm queued={() => query.refetch()} />}
      {!!data?.jobs.length && (
        <div className="flex items-center justify-between">
          <h3>Last 24 hours</h3>
          <button
            className="btn"
            onClick={() =>
              confirm("Clear assistant history and cancel pending jobs?") &&
              submit("clear")
            }
          >
            Clear history
          </button>
        </div>
      )}
      {data?.jobs.map((j) => (
        <article className="card grid gap-3 min-w-0 break-words" key={j.id}>
          <small>
            {
              (
                {
                  rules: j.reply
                    ? "Acknowledgment template"
                    : "Source excerpts",
                  cloud: "Workers AI",
                  local: j.documentName
                    ? "Local document report"
                    : "Local Ollama",
                  queued: "Waiting for local companion",
                  running: "Processing locally",
                  failed: "Local attempts exhausted. Try again.",
                } as Record<string, string>
              )[j.state]
            }
          </small>
          <h3>{j.question}</h3>
          {j.reply && j.answer ? (
            <DraftReview reply={j.reply} answer={j.answer} />
          ) : (
            <div className="whitespace-pre-wrap">{j.answer}</div>
          )}
          {j.documentName && j.answer && (
            <DocumentTask name={j.documentName} answer={j.answer} />
          )}
          {j.sources.map((s, i) => (
            <div
              key={s.id}
              className="flex flex-wrap gap-2 items-center justify-between"
            >
              <a href={"#Smart%20Inbox?message=" + encodeURIComponent(s.id)}>
                [{i + 1}] {s.subject || "No subject"}
              </a>
              {!j.reply && (
                <button
                  className="btn"
                  onClick={() => {
                    setTarget(s);
                    agree(false);
                    if (mode === "semantic") choose("rules");
                    write("Draft a concise response without commitments.");
                    document
                      .querySelector<HTMLTextAreaElement>(
                        'textarea[aria-label="Question"]',
                      )
                      ?.focus();
                  }}
                >
                  Draft reply
                </button>
              )}
            </div>
          ))}
          {j.answer && (
            <details>
              <summary>Teach a preference</summary>
              <form
                className="grid gap-2 mt-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const values = new FormData(form);
                  if (
                    !confirm("Approve this correction as a lasting preference?")
                  )
                    return;
                  try {
                    await api("/memory", {
                      text: values.get("text"),
                      contact: values.get("contact") || undefined,
                      confirmed: true,
                      feedback: j.id,
                    });
                    client.invalidateQueries({ queryKey: ["/memory"] });
                    form.reset();
                    form.closest("details")?.removeAttribute("open");
                    fail("");
                    alert("Approved correction saved in AI Memory.");
                  } catch (error) {
                    fail((error as Error).message);
                  }
                }}
              >
                <p>
                  Save only the guidance you enter. The original answer stays
                  out of memory.
                </p>
                <input
                  name="text"
                  aria-label="Correction"
                  required
                  maxLength={500}
                  placeholder="Always use my full name in formal replies"
                />
                <input
                  name="contact"
                  aria-label="Only for sender"
                  type="email"
                  placeholder="Optional sender email"
                />
                <button className="btn">Approve correction</button>
              </form>
            </details>
          )}
          {window.speechSynthesis && j.answer && (
            <div className="flex gap-3">
              <button className="btn" onClick={() => read(j.answer!)}>
                <Volume2 size={16} />
                Read locally
              </button>
              <button className="btn" onClick={() => speechSynthesis.cancel()}>
                Stop speech
              </button>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

export default function Assistant({ page }: { page: string }) {
  return page === "AI Memory" ? <MemoryView /> : <Chat />;
}

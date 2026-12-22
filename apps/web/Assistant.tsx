import { takeQuestion } from "./deviceStorage";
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
  purpose?: string;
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
  async function save(value: { id?: string; text?: string; version?: string }) {
    lock(true);
    fail("");
    try {
      await api("/memory", {
        ...value,
        version: value.version ?? (value.id === id ? version : undefined),
        ...(value.text
          ? {
              contact: contact.trim() || undefined,
              expires: expires ? Date.parse(expires + "T23:59:59Z") : undefined,
              confirmed: true,
            }
          : {}),
      });
      if (value.id) client.removeQueries({ queryKey: ["/ai"] });
      if (value.id === id) reset();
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
                ) && save({ id: m.id, version: m.version })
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
  const [question, write] = useState(takeQuestion);
  const [target, setTarget] = useState<{ id: string; subject: string }>();
  const [task, setTask] = useState("ask");
  const [tone, setTone] = useState("professional");
  const [language, setLanguage] = useState("");
  const writing = !target && task !== "ask";
  const review = task === "message" || task === "thread";
  const styled = ["reply", "compose", "rewrite"].includes(task);
  const [mode, choose] = useState("rules");
  const [consent, agree] = useState(false);
  const [code, display] = useState("");
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const [listening, listen] = useState(false);
  const recognizer = useRef<any>(null);
  const cloud = mode === "cloud" || mode === "hybrid";
  useEffect(() => {
    if (!data) return;
    if (
      (!data.paired && (mode === "local" || mode === "semantic")) ||
      (cloud && (!data.cloud || !settings.data?.cloudAI))
    ) {
      choose("rules");
      agree(false);
    }
  }, [mode, data, cloud, settings.data?.cloudAI]);
  useEffect(() => {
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
  function focusSource(
    s: { id: string; subject: string },
    task: "message" | "thread" | "reply",
  ) {
    if (question.trim() && !confirm("Replace your unsent question or draft?"))
      return;
    setTarget(s);
    setTask(task);
    agree(false);
    choose("rules");
    write(
      task === "reply"
        ? "Draft a concise response without commitments."
        : "Summarize key points and explain what needs attention.",
    );
    document
      .querySelector<HTMLTextAreaElement>('textarea[aria-label="Question"]')
      ?.focus();
  }
  async function submit(action: string) {
    lock(true);
    fail("");
    agree(false);
    try {
      const result = await api(
        "/ai/" + action,
        action === "ask"
          ? {
              question,
              mode,
              consent: cloud && consent,
              replyTo: task === "reply" ? target?.id : undefined,
              review: review
                ? { id: target?.id, thread: task === "thread" }
                : undefined,
              writing: writing ? task : undefined,
              tone: styled ? tone : undefined,
              language: task === "translate" ? language : undefined,
            }
          : {},
      );
      if (action === "ask") {
        setTarget(undefined);
        setTask("ask");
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
      r.onresult = (e: any) => {
        agree(false);
        write((old: string) =>
          (old + " " + e.results[0][0].transcript).trim().slice(0, 1200),
        );
      };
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
        className="card grid gap-4 min-w-0"
        data-unsaved-draft={!!question.trim()}
        onSubmit={(e) => {
          e.preventDefault();
          submit("ask");
        }}
      >
        <h2 className="flex items-center gap-3">
          <Sparkles color="var(--accent)" size={20} />
          Ask your inbox
        </h2>
        <div className="flex flex-wrap gap-3">
          {!target && (
            <select
              aria-label="Assistant task"
              disabled={busy}
              value={task}
              onChange={(e) => {
                setTask(e.target.value);
                agree(false);
                choose(
                  e.target.value !== "ask" && data?.paired ? "local" : "rules",
                );
              }}
            >
              <option value="ask">Inbox search and briefing</option>
              <option value="compose">Compose from notes</option>
              <option value="rewrite">Rewrite an email</option>
              <option value="proofread">Fix grammar and spelling</option>
              <option value="translate">Translate text</option>
            </select>
          )}
          {styled && (
            <select
              aria-label="Writing style"
              disabled={busy}
              value={tone}
              onChange={(e) => {
                setTone(e.target.value);
                agree(false);
              }}
            >
              <option value="professional">Professional</option>
              <option value="friendly">Friendly</option>
              <option value="formal">Formal</option>
            </select>
          )}
          {task === "translate" && (
            <input
              required
              aria-label="Target language"
              disabled={busy}
              placeholder="Target language"
              minLength={2}
              maxLength={40}
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                agree(false);
              }}
            />
          )}
        </div>
        <p>
          {writing
            ? "Use your own text or notes. No inbox messages are included. Results depend on model and language support. Check the output before copying it."
            : review
              ? "Rules highlight possible actions and dates. Choose a model for a generated summary and follow-up suggestions. A conversation includes the selected message and up to four other recent cached messages from its thread."
              : "Search up to 100 cached primary messages. Check the sources before using a draft or recommendation. The assistant cannot send mail."}
        </p>
        {task === "ask" && (
          <p>
            Try “starred emails with attachments received yesterday” or search
            loaded mail from other accounts in{" "}
            <a href="#Unified%20Inbox">Unified Inbox</a>.
          </p>
        )}
        {task === "ask" && (
          <div className="row">
            {[
              "Daily briefing",
              "Weekly productivity summary",
              "Show pending commitments",
              "What deadlines do I have tomorrow?",
              "Which clients have not responded?",
            ].map((q) => (
              <button
                key={q}
                type="button"
                className="btn"
                disabled={busy}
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
            <strong className="min-w-0 break-words">
              {review
                ? task === "thread"
                  ? "Review conversation"
                  : "Review message"
                : "Draft reply"}{" "}
              · {target.subject}
            </strong>
            <button
              className="btn"
              type="button"
              disabled={busy}
              onClick={() => {
                setTask("ask");
                setTarget(undefined);
                write("");
                agree(false);
              }}
            >
              {review ? "Cancel review" : "Cancel reply"}
            </button>
          </div>
        )}
        <textarea
          required
          rows={3}
          placeholder={
            writing
              ? task === "compose"
                ? "Enter notes and key facts…"
                : "Paste your text here…"
              : "Summarize unread messages…"
          }
          disabled={busy}
          readOnly={review && mode === "rules"}
          aria-label="Question"
          maxLength={1200}
          value={question}
          onChange={(e) => {
            write(e.target.value);
            agree(false);
          }}
        />
        <div className="flex flex-wrap gap-3">
          <select
            aria-label="Processing mode"
            disabled={busy}
            value={mode}
            onChange={(e) => {
              choose(e.target.value);
              agree(false);
            }}
          >
            <option value="rules" disabled={writing}>
              {writing
                ? "Choose an AI provider"
                : review
                  ? "Rule-based highlights"
                  : target
                    ? "Acknowledgment template"
                    : "Rules and excerpts"}
            </option>
            {data?.paired && (
              <>
                <option value="local">Local Ollama</option>
                {task === "ask" && (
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
            <button
              className="btn"
              type="button"
              disabled={busy || (review && mode === "rules" && !listening)}
              onClick={dictate}
            >
              <Mic size={16} />
              {listening ? "Stop" : "Dictate locally"}
            </button>
          )}
          <button
            className="btn primary ml-auto"
            disabled={
              !data ||
              busy ||
              listening ||
              !question.trim() ||
              (cloud && !consent) ||
              (writing && mode === "rules")
            }
          >
            <ArrowUp size={17} />
            {busy
              ? "Working…"
              : writing
                ? "Generate"
                : review
                  ? "Review"
                  : target
                    ? "Draft reply"
                    : "Ask"}
          </button>
        </div>
        {writing && mode === "rules" && (
          <p>
            Pair a computer running Ollama or select a configured AI provider
            below the text box.
          </p>
        )}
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
              disabled={busy}
              checked={consent}
              onChange={(e) => agree(e.target.checked)}
            />
            Allow Workers AI to process{" "}
            {writing
              ? "my text and writing request"
              : "this question and up to five email excerpts with senders, dates and subjects"}
            {!review &&
              (!writing || styled) &&
              " and up to eight preference snippets"}{" "}
            this time.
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
            replaces the previous one. Finish pending requests or revoke the old
            device before pairing another.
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
                    : "Rule-based result",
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
            {j.purpose && " · " + j.purpose}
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
                <div className="flex flex-wrap gap-2">
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => focusSource(s, "message")}
                  >
                    Review message
                  </button>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => focusSource(s, "thread")}
                  >
                    Review thread
                  </button>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => focusSource(s, "reply")}
                  >
                    Draft reply
                  </button>
                </div>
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

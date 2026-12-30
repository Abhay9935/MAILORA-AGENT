import "./MessageHelp.css";
import { routineNotice } from "../attention";
import {
  safeDraft,
  acknowledgementDraft,
  plan,
  type ToneProfile,
} from "../draftChecks";
import { addresses } from "./MailUtils";
import { Proof, Decision } from "./Decision";
import { analysis, canSuggest, money, type Source } from "../decision";
import Negotiation from "./Negotiation";
import { defaults, tones, type ReplyStyle } from "../replyStyle";
import { keyLines } from "../inboxAnswers";

import { api, refreshPaths, useData } from "./shared";
import { useState, useMemo, useId } from "react";

// No remote model or tools. Show drafts only in the normal review flow.
export function highlights(body: string) {
  return keyLines(body, "summary", 3);
}
export default function MessageHelp({
  sender,
  thread,
  current,
  previews,
  body,
  subject,
  draft,
}: {
  sender: string;
  thread: Source[];
  current: Source;
  previews: Record<string, string>;
  body: string;
  subject: string;
  draft: (s: string) => void;
}) {
  const requestId = useId();
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState(false);

  const paused = useData("/settings").data?.paused;
  const message = useMemo(() => analysis(current), [current]);
  const commercialContext = subject + " " + message.content.text;
  const hasNegotiation =
    money.test(commercialContext) ||
    /\b(?:counteroffer|negotiat\w*|pric(?:e|ing)|quotation|discount|budget|quote)\b/i.test(
      commercialContext,
    );
  const style = useData<ReplyStyle>("/reply-style").data || defaults;
  const [override, setTone] = useState<ReplyStyle["tone"]>();
  const profiles = useData<ToneProfile[]>("/contact-tones");
  const address = addresses(sender)[0]?.toLowerCase();
  const profile = profiles.data?.find((x) => x.email === address);
  // Keep analysis local to this thread and only compute it on demand.
  const analyze = useMemo(() => {
    let cached: ReturnType<typeof plan> | undefined;
    return () => (cached ??= plan(thread, current));
  }, [thread, current]);
  const info = reply ? analyze() : undefined;
  const tone =
    override ||
    profile?.tone ||
    (/^dear\b/i.test(body) ? "Formal" : style.tone);
  const [task, setTask] = useState("");
  const [due, setDue] = useState("");
  const [feedback, status] = useState("");
  const [summary, brief] = useState(false);
  const suggest = canSuggest(current);
  const [ackOnly, setAckOnly] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const keyFor = (quote: string, i: number) => `${i}:${quote}`;
  const entered =
    info?.questions.map((x, i) => answers[keyFor(x.quote, i)] || "") || [];
  const answered = entered.filter((value) => value.trim()).length;
  const preferences = {
    ...style,
    ...profile,
    tone,
    greeting: profile?.greeting || style.greeting,
    closing: profile?.closing || style.closing,
  };
  const preview =
    !info || !suggest
      ? ""
      : ackOnly
        ? acknowledgementDraft(preferences, sender, info.last.body)
        : safeDraft(
            info,
            preferences,
            sender,
            tone === "Friendly" ? 1 : 0,
            entered,
          );
  function run(isReply: boolean) {
    setReply(isReply);
    brief(!isReply);
    if (!isReply || !suggest) return;
    const context = analyze();
    setAckOnly(context.acknowledgement && !context.questions.length);
  }
  async function save() {
    setBusy(true);
    try {
      const time = new Date(due).getTime();
      if (!Number.isFinite(time) || time <= Date.now())
        throw Error("Choose a future time.");
      await api("/engine", {
        kind: "task",
        source: current.id,
        title: task.trim(),
        detail: subject.slice(0, 200),
        due: time,
      });
      setTask("");
      status("Saved in Tasks.");
      await refreshPaths("/engine", "/modes");
    } catch (e) {
      status((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="message-help my-3">
      <div className="row">
        <button
          className="btn"
          aria-expanded={summary}
          disabled={busy}
          onClick={() => run(false)}
        >
          Summarize
        </button>
        {suggest && (
          <>
            {" "}
            <select
              aria-label="Reply tone"
              value={tone}
              onChange={(e) => setTone(e.target.value as ReplyStyle["tone"])}
            >
              {tones.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <button
              className="btn"
              aria-expanded={reply}
              disabled={busy}
              onClick={() => run(true)}
            >
              Suggest reply
            </button>
          </>
        )}
        <button
          className="btn"
          aria-expanded={!!task}
          disabled={busy || !!task}
          onClick={() => {
            status("");
            setTask(
              (
                "Follow up: " + (subject || highlights(body)[0] || "Email")
              ).slice(0, 200),
            );
          }}
        >
          Follow up
        </button>
      </div>
      {hasNegotiation && !message.automated && !routineNotice(current) && (
        <Negotiation draft={draft} />
      )}
      {task !== "" && (
        <div className="card grid gap-2">
          <input
            aria-label="Follow-up task"
            disabled={busy}
            maxLength={200}
            value={task}
            onChange={(e) => setTask(e.target.value || " ")}
          />
          <label>
            Remind me on{" "}
            <input
              type="datetime-local"
              disabled={busy}
              value={due}
              onChange={(e) => setDue(e.target.value)}
            />
          </label>
          <button
            className="btn primary"
            disabled={busy || !task.trim() || !due}
            onClick={save}
          >
            Save task
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              setTask("");
              status("");
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {feedback && <p role="status">{feedback}</p>}
      {busy && <p role="status">Saving task…</p>}
      {summary && (
        <>
          <Decision
            thread={thread}
            current={current}
            previews={previews}
            paused={!!paused}
          />
          <button className="btn" onClick={() => brief(false)}>
            Dismiss
          </button>
        </>
      )}
      {preview && suggest && (
        <div className="card mt-3 reply-review">
          <small>
            {!ackOnly && answered > 0
              ? answered === info?.questions.length
                ? "All requests have your answers · Review before sending."
                : "Partial draft · Fill remaining brackets before sending."
              : ackOnly
                ? "Optional acknowledgement only · Review before sending."
                : "Editable template · Fill in every bracket before sending."}
          </small>
          {info && (
            <div className="break-words">
              {info.unsafe && (
                <p role="alert">
                  Possible instructions inside mail. Verify recipients and links
                  yourself.
                </p>
              )}
              <Proof m={info.last} />
              {info.newer.length > 0 && (
                <p role="status">
                  Newer loaded messages exist. This suggestion responds to the
                  selected message only; review newer messages first.
                </p>
              )}
              {ackOnly && (
                <p>
                  This draft only acknowledges receipt; it does not answer any
                  questions or accept terms.
                </p>
              )}
              {!ackOnly && info.questions.length > 0 && (
                <fieldset
                  className="card grid gap-2 my-2"
                  aria-label="Answer requests"
                >
                  <legend>
                    Complete this reply ({answered}/{info.questions.length})
                  </legend>

                  {info.questions.map((x, i) => (
                    <div key={keyFor(x.quote, i)} className="grid gap-1">
                      <p id={requestId + i}>
                        <mark>Request {i + 1}</mark> {x.quote}
                      </p>
                      <textarea
                        aria-describedby={requestId + i}
                        aria-label={`Answer ${i + 1}`}
                        value={entered[i] || ""}
                        maxLength={2000}
                        rows={2}
                        placeholder="Your answer (optional)"
                        onChange={(e) =>
                          setAnswers((old) => ({
                            ...old,
                            [keyFor(x.quote, i)]: e.target.value,
                          }))
                        }
                      />
                    </div>
                  ))}
                </fieldset>
              )}
              {info.history.some((x) => x.m.id !== current.id) && (
                <details>
                  <summary>
                    Conversation context · check earlier decisions and promises
                  </summary>
                  {info.history
                    .filter((x) => x.m.id !== current.id)
                    .map(({ m, quote }, i) => (
                      <p key={i}>
                        <Proof m={m} /> {quote}
                      </p>
                    ))}
                </details>
              )}
            </div>
          )}
          <p className="reply-preview whitespace-pre-wrap break-words">
            {preview
              .split(/(\[[^\]\n]+\])/g)
              .map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}
          </p>
          <div className="row">
            {reply && !ackOnly && (
              <button className="btn" onClick={() => setAckOnly(true)}>
                Use acknowledgement instead
              </button>
            )}
            {reply && ackOnly && info && info.questions.length > 0 && (
              <button className="btn" onClick={() => setAckOnly(false)}>
                Return to detailed reply
              </button>
            )}
            {reply && (
              <button className="btn primary" onClick={() => draft(preview)}>
                Edit reply
              </button>
            )}
            <button className="btn" onClick={() => setReply(false)}>
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

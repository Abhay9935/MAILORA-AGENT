import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Inbox,
  CheckSquare,
  Star,
  RotateCcw,
  Sparkles,
  Search,
  Reply,
  ChevronLeft,
} from "lucide-react";
import { lines, points } from "../decision";
import { signalsFor } from "../attention";
import { safeDraft, plan, reviewWarnings } from "../draftChecks";
import { defaults } from "../replyStyle";

const samples = [
  [
    "Maya Shah",
    "Pilot launch approval",
    "The student council approved the pilot for 60 students. We have reserved the seminar room for Friday.\n\nCould you confirm the launch date by 3 pm today? I’ll share the invitation once we have your confirmation.",
    "Confirm the pilot launch date",
    "9:42 AM",
  ],
  [
    "Neil Rao",
    "Budget for the campus event",
    "The new venue quote is ₹12,000. That leaves ₹3,000 for printing.\n\nPlease review the revised budget before Thursday.",
    "Review the revised event budget",
    "9:18 AM",
  ],
  [
    "Isha Mehta",
    "Feedback from our first interviews",
    "We finished eight interviews yesterday. Six students described missing a follow-up after reading a message.\n\nCan you share the interview notes with the team?",
    "Share the interview notes",
    "8:55 AM",
  ],
  [
    "Leo Park",
    "Design review moved to Friday",
    "We moved the design review to Friday at 11 am. The team will meet in Studio 2.\n\nCan you bring the mobile prototype?",
    "Bring the prototype to Studio 2",
    "8:31 AM",
  ],
  [
    "Aditi Roy",
    "Presentation rehearsal",
    "The projector and microphone are ready. We have ten minutes for the presentation and five for questions.\n\nPlease send your slides today.",
    "Send the presentation slides",
    "Yesterday",
  ],
  [
    "Sam Patel",
    "Mentor introductions",
    "Our alumni group agreed to introduce us to two founders. Both teams are working on productivity tools.\n\nWould you prefer a morning or afternoon call?",
    "Reply with a preferred time",
    "Yesterday",
  ],
].map(([from, subject, body, task, time], i) => ({
  from,
  subject,
  body,
  task,
  time,
  id: String(i),
  labels: ["INBOX"],
  date: Date.now() - i * 3600000,
}));
function Demo() {
  const [view, go] = useState("Smart Inbox"),
    [query, search] = useState(""),
    [index, open] = useState(0),
    [stars, star] = useState([0]),
    [tasks, add] = useState<number[]>([]),
    [done, finish] = useState<number[]>([]),
    [drafts, edit] = useState<Record<number, string>>({}),
    [brief, show] = useState(false),
    [reading, read] = useState(false);
  const m = samples[index],
    draft = drafts[index],
    signals = signalsFor(m);
  const visible = samples
    .map((_, i) => i)
    .filter(
      (i) =>
        (view === "Tasks"
          ? tasks.includes(i)
          : view === "Starred"
            ? stars.includes(i)
            : true) &&
        [samples[i].from, samples[i].subject, samples[i].body]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
  const toggle = (items: number[], id: number) =>
    items.includes(id) ? items.filter((x) => x !== id) : [...items, id];
  function select(i: number) {
    open(i);
    show(false);
    read(true);
  }
  function change(text: string) {
    edit({ ...drafts, [index]: text });
  }
  const tabs = [
    ["Smart Inbox", Inbox],
    ["Starred", Star],
    ["Tasks", CheckSquare],
  ] as const;
  return (
    <>
      <header>
        <strong>
          <img width="36" alt="" src="/mark.svg" />
          Mailora
        </strong>
        <span>Interactive demo · Fictional mail</span>
        <button onClick={() => location.reload()}>
          <RotateCcw />
          Reset
        </button>
      </header>
      <main>
        <nav>
          {tabs.map(([name, Icon]) => (
            <button
              key={name}
              aria-pressed={view === name}
              onClick={() => {
                go(name);
                search("");
                read(false);
                show(false);
                open(
                  name === "Tasks"
                    ? (tasks[0] ?? 0)
                    : name === "Starred"
                      ? (stars[0] ?? 0)
                      : 0,
                );
              }}
            >
              <Icon />
              {name}
              {name === "Tasks" &&
                " (" + tasks.filter((i) => !done.includes(i)).length + ")"}
            </button>
          ))}
        </nav>
        <section className={reading ? "reading" : ""}>
          <aside>
            <label>
              <Search />
              <input
                type="search"
                aria-label="Search sample mail"
                placeholder="Search sample mail"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {visible.map((i) => {
              const x = samples[i];
              return (
                <button
                  className="message"
                  aria-pressed={index === i}
                  key={i}
                  onClick={() => select(i)}
                >
                  <span>
                    <b>{x.from}</b>
                    <small>{x.time}</small>
                  </span>
                  <strong>
                    {view === "Tasks"
                      ? (done.includes(i) ? "✓ " : "") + x.task
                      : x.subject}
                  </strong>
                  <small>{x.body}</small>
                </button>
              );
            })}
            {!visible.length && (
              <p>
                {query
                  ? "No matches."
                  : view === "Tasks"
                    ? "Open an email and choose Create task."
                    : "Star an email to save it here."}
              </p>
            )}
          </aside>
          {visible.includes(index) ? (
            <article>
              <button className="back" onClick={() => read(false)}>
                <ChevronLeft />
                Back to list
              </button>
              <div className="title">
                <h1>{m.subject}</h1>
                <button
                  aria-label="Star message"
                  aria-pressed={stars.includes(index)}
                  onClick={() => star(toggle(stars, index))}
                >
                  <Star
                    fill={stars.includes(index) ? "currentColor" : "none"}
                  />
                </button>
              </div>
              <div className="sender">
                <b>
                  {m.from
                    .split(" ")
                    .map((x) => x[0])
                    .join("")}
                </b>
                <div>
                  <strong>{m.from}</strong>
                  <small>To me · {m.time}</small>
                </div>
              </div>
              <p>Hi Alex,</p>
              <p>{m.body}</p>
              <p>{m.from.split(" ")[0]}</p>
              <div className="actions">
                <button
                  className="primary"
                  aria-expanded={brief}
                  onClick={() => show(!brief)}
                >
                  <Sparkles />
                  {brief ? "Hide summary" : "Summarize"}
                </button>
                <button
                  onClick={() =>
                    change(
                      draft ??
                        safeDraft(
                          plan([m], m),
                          {
                            ...defaults,
                            greeting: "Hi",
                            closing: "Best",
                            name: "Alex",
                          },
                          m.from,
                        ),
                    )
                  }
                >
                  <Reply />
                  Draft reply
                </button>
                <button
                  disabled={tasks.includes(index)}
                  onClick={() => add([...tasks, index])}
                >
                  <CheckSquare />
                  {tasks.includes(index) ? "Task created" : "Create task"}
                </button>
              </div>
              {brief && (
                <div className="summary">
                  <strong>Key lines</strong>
                  {points(lines(m))
                    .filter((x) =>
                      x.tags.some((t) =>
                        ["Request", "Question", "Decision", "Amount"].includes(
                          t,
                        ),
                      ),
                    )
                    .slice(0, 2)
                    .map((x) => (
                      <p key={x.quote}>{x.quote}</p>
                    ))}
                  <small>{signals.reasons.join(" · ")}</small>
                </div>
              )}
              {tasks.includes(index) && (
                <label className="task">
                  <input
                    type="checkbox"
                    checked={done.includes(index)}
                    onChange={() => finish(toggle(done, index))}
                  />
                  {m.task}
                </label>
              )}
              {draft !== undefined && (
                <div className="draft">
                  <strong>Reply draft</strong>
                  <small>
                    Replace bracketed text with your answer. Sending is
                    disabled.
                  </small>
                  <textarea
                    autoFocus
                    aria-label="Reply draft"
                    value={draft}
                    onChange={(e) => change(e.target.value)}
                  />
                  {reviewWarnings(draft, m.body, 0, []).map((w) => (
                    <small key={w}>{w}</small>
                  ))}
                </div>
              )}
            </article>
          ) : (
            <article>
              <h1>
                {visible.length ? "Choose a message" : "Nothing here yet"}
              </h1>
              <p>Try another search or return to Smart Inbox.</p>
            </article>
          )}
        </section>
        <footer>
          Sample workspace · Changes stay in this tab and reset on reload. No
          Gmail connection or sending.
        </footer>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Demo />);

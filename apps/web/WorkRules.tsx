import { useState } from "react";
import { plan, matches, type Rule, type Item } from "../api/enginePolicy";
import { useData } from "./shared";

export function ParseRule({
  apply,
}: {
  apply: (subject: string, task: string) => void;
}) {
  const [text, setText] = useState("");
  const parsed =
    /^when (?:the )?subject contains (.{1,200}?),\s*create (?:a )?task (.{1,200})$/i.exec(
      text.trim(),
    );
  return (
    <div className="wk-stack">
      <label>
        Use a sentence (optional)
        <input
          maxLength={460}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="When subject contains review, create task Check PR"
        />
      </label>
      {text &&
        (parsed ? (
          <button
            className="btn"
            type="button"
            onClick={() => {
              apply(parsed[1].trim(), parsed[2].trim());
              setText("");
            }}
          >
            Fill fields for review
          </button>
        ) : (
          <p>
            Use “When subject contains review, create task Check PR” with your
            own keyword and task.
          </p>
        ))}
    </div>
  );
}

export function RulePreview({
  title,
  ruleOptions,
  detail,
  others,
}: {
  title: string;
  ruleOptions: Rule;
  detail: string;
  others: Item[];
}) {
  const mail = useData<Parameters<typeof plan>[0][]>("/google/messages");
  const settings = useData<{ mode: string }>("/settings");
  if (mail.error || settings.error)
    return <p>Preview unavailable. Check your connection.</p>;
  if (!mail.data || !settings.data) return <p>Checking cached messages…</p>;
  const rule: Item = {
    kind: "rule",
    title,
    rule: ruleOptions,
    detail,
    id: "preview",
    state: "active",
    created: 0,
    due: null,
  };
  const eligible = mail.data.filter(
    (m) =>
      m.labels.includes("INBOX") &&
      !m.labels.some((l) => ["SENT", "DRAFT", "TRASH", "SPAM"].includes(l)),
  );
  const profile = ruleOptions.mode ?? "Personal";
  const matched = eligible.filter((m) => matches(m, rule, profile));
  const overlaps = matched.filter((m) =>
    others.some((i) => matches(m, { ...i, created: 0 }, profile)),
  );
  const decisions = matched.map((m) =>
    plan(m, [rule], settings.data.mode, Date.now(), profile),
  );
  const active = decisions.filter((d) => d.item?.state === "active").length;
  const review = decisions.filter((d) => d.item?.state === "review").length;
  return (
    <aside>
      <strong>
        {settings.data.mode} preview · {matched.length} of {eligible.length}{" "}
        cached messages match in {profile} mode
      </strong>
      <p>
        Before contact restrictions, this rule alone would create {active} tasks
        and flag {review} items for review. Shadow mode only records proposals.
        Existing mail will not be reprocessed.
      </p>
      {overlaps.length > 0 && (
        <p role="alert">
          {overlaps.length} matches overlap with other active rules. Only the
          first matching rule applies.
        </p>
      )}
    </aside>
  );
}

export function Options({
  value: v,
  change,
}: {
  value: Rule;
  change: (rule: Rule) => void;
}) {
  function set(key: keyof Rule, value: unknown) {
    change({ ...v, [key]: value || undefined });
  }
  return (
    <details>
      <summary className="cursor-pointer">
        Conditions and private actions
      </summary>
      <div className="wk-stack mt-3">
        <p>
          All conditions must match. Use * as the subject for any subject.
          Address headers are unverified.
        </p>
        {(["sender", "recipient", "contains"] as const).map((k) => (
          <label key={k}>
            {k === "sender"
              ? "Sender address"
              : k === "recipient"
                ? "To or Cc address"
                : "Body contains"}
            <input
              type={k === "contains" ? "text" : "email"}
              maxLength={k === "contains" ? 120 : 254}
              value={v[k] ?? ""}
              onChange={(e) => set(k, e.target.value)}
            />
          </label>
        ))}
        <label>
          Category
          <select
            value={v.category ?? ""}
            onChange={(e) => set("category", e.target.value)}
          >
            <option value="">Any category</option>
            {[
              "task",
              "other",
              "subscription",
              "commitment",
              "opportunity",
              "sensitive",
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Personal mode
          <select
            value={v.mode ?? ""}
            onChange={(e) => set("mode", e.target.value)}
          >
            <option value="">Any mode</option>
            {[
              "Personal",
              "Exam",
              "Developer",
              "Business",
              "Vacation",
              "Do Not Disturb",
              "Focus",
              "Custom",
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        {(["after", "before"] as const).map((k) => (
          <label key={k}>
            Received {k} (local time)
            <input
              type="datetime-local"
              value={
                v[k]
                  ? new Date(v[k] - new Date(v[k]).getTimezoneOffset() * 60000)
                      .toISOString()
                      .slice(0, 16)
                  : ""
              }
              onChange={(e) => set(k, Date.parse(e.target.value))}
            />
          </label>
        ))}
        <div>
          <input
            id="rule-files"
            type="checkbox"
            checked={!!v.attachments}
            onChange={(e) => set("attachments", e.target.checked)}
          />
          <label className="!inline" htmlFor="rule-files">
            Has attachments
          </label>
        </div>
        <div>
          <input
            id="rule-important"
            type="checkbox"
            checked={!!v.important}
            onChange={(e) => set("important", e.target.checked)}
          />
          <label className="!inline" htmlFor="rule-important">
            Marked important
          </label>
        </div>
        <label>
          Tag this task
          <input
            maxLength={32}
            value={v.tag ?? ""}
            onChange={(e) => set("tag", e.target.value)}
          />
        </label>
        <label>
          Set task due this many hours from receipt
          <input
            type="number"
            min={1}
            max={720}
            value={v.hours ?? ""}
            onChange={(e) => set("hours", e.target.valueAsNumber)}
          />
        </label>
        <div>
          <input
            id="rule-approval"
            type="checkbox"
            checked={!!v.approval}
            onChange={(e) => set("approval", e.target.checked)}
          />
          <label className="!inline" htmlFor="rule-approval">
            Require approval even in Autonomous mode
          </label>
        </div>
        <p>
          Sensitive messages, opportunities and commitments take precedence over
          rule actions.
        </p>
      </div>
    </details>
  );
}

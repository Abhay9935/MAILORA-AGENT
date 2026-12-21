import { useState, type FormEvent } from "react";
import {
  BookOpen,
  MessagesSquare,
  GitPullRequest,
  Send,
  ExternalLink,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { api, useData } from "./shared";
import type { Connection, Provider } from "../api/connectors";
import type { Evidence } from "../api/connectorsHttp";

const sources = {
  github: {
    name: "GitHub",
    icon: GitPullRequest,
    target: "Issue or pull request",
    example: "owner/repository#42",
    credential: "Fine-grained personal access token",
    help: "Choose a repository and grant read access to Issues and Pull requests. You can look up other numbers in this repository. Reads the issue or PR and up to 10 comments, 10 reviews and 10 inline comments.",
    revoke: "Delete the token in GitHub developer settings.",
  },
  notion: {
    name: "Notion",
    icon: BookOpen,
    target: "Page ID",
    example: "32 hexadecimal digits",
    credential: "Internal integration secret",
    help: "Share the page with a read-content integration. Reads text from the first 20 top-level blocks only.",
    revoke:
      "Remove the integration from this page and rotate the secret in Notion.",
  },
  slack: {
    name: "Slack",
    icon: MessagesSquare,
    target: "Channel ID",
    example: "C01234567",
    credential: "Bot token",
    help: "Invite the bot to the channel. Grant channels:history for a public channel or groups:history for a private one. Reads text from up to 10 recent messages.",
    revoke: "Remove the bot from this channel and revoke its token in Slack.",
  },
  telegram: {
    name: "Telegram",
    icon: Send,
    target: "Group or channel ID",
    example: "-1001234567890",
    credential: "Bot token",
    help: "Use a dedicated bot with privacy mode enabled. Reads group details and the current pin. Telegram requires the bot token in the request URL. Avoid using this with URL logging enabled.",
    revoke: "Remove the bot from the group and revoke its token in BotFather.",
  },
};
type Result = { connection: Connection; evidence: Evidence[] };
const names = Object.keys(sources) as Provider[];

export default function Connectors() {
  const checks = useData<Connection[]>("/connectors");
  return (
    <section className="card">
      <h2>Research sources</h2>
      <p>
        Connect one resource per service. MailOS reads it on request and stores
        the credential encrypted. Results stay out of AI prompts and are cleared
        when you leave this view.
      </p>
      {checks.error ? (
        <p role="alert">{checks.error.message}</p>
      ) : !checks.data ? (
        <p>Loading connections…</p>
      ) : (
        names.map((id) => (
          <Source
            key={id}
            id={id}
            status={checks.data.find((c) => c.id === id)}
            reload={async () => {
              await checks.refetch();
            }}
          />
        ))
      )}
    </section>
  );
}

function Source({
  id,
  status,
  reload,
}: {
  id: Provider;
  status?: Connection;
  reload: () => Promise<void>;
}) {
  const info = sources[id];
  const Icon = info.icon;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result>();
  const wait = status && status.retryAt > Date.now();
  const expired = status?.state === "Checking access" && !wait;
  const state = expired
    ? "Check interrupted"
    : status?.state || "Not connected";
  const current =
    result && result.connection.checked === status?.checked ? result : null;
  async function run(body: Record<string, string>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const response = await api<Result>("/connectors/" + id, body);
      if (body.action !== "disconnect") setResult(response);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connection failed.");
    } finally {
      await reload();
      setBusy(false);
    }
  }
  function connect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    form.reset();
    void run({
      action: "connect",
      target: String(data.get("target")),
      token: String(data.get("token")),
    });
  }
  return (
    <details className="mt-4 border-t border-[var(--line)] pt-4">
      <summary className="flex flex-wrap items-center gap-2">
        <Icon size={17} aria-hidden />
        <strong>{info.name}</strong>
        <span
          className="ml-auto text-sm"
          style={{
            color: state === "Connected" ? "var(--cyan)" : "var(--muted)",
          }}
        >
          {state} {status?.saved ? "· Manage" : "· Set up"}
        </span>
      </summary>
      <div className="mt-3 grid min-w-0 gap-3">
        <p>{info.help}</p>
        {status && (
          <small className="break-all">
            {status.target} · {new Date(status.checked).toLocaleString()}{" "}
            {wait &&
              "· Retry after " + new Date(status.retryAt).toLocaleTimeString()}
          </small>
        )}
        {!status?.saved && (
          <form
            method="post"
            autoComplete="off"
            className="grid gap-3"
            onSubmit={connect}
          >
            <label>
              {info.target}
              <input
                className="mt-1 block w-full"
                name="target"
                required
                maxLength={180}
                placeholder={info.example}
                autoCapitalize="none"
                spellCheck={false}
                defaultValue={status?.target}
              />
            </label>
            <label>
              {info.credential}
              <input
                className="mt-1 block w-full"
                name="token"
                type="password"
                autoComplete="new-password"
                required
                maxLength={320}
              />
            </label>
            <button
              className="btn primary justify-self-start"
              disabled={busy || wait}
            >
              Connect and read
            </button>
          </form>
        )}
        {status?.saved && id === "github" && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const issue = String(new FormData(e.currentTarget).get("issue"));
              void run({ action: "read", issue });
            }}
          >
            <label>
              Issue or pull request number
              <input
                key={status.target}
                name="issue"
                required
                inputMode="numeric"
                pattern="[1-9][0-9]{0,9}"
                className="block w-full mt-1"
                defaultValue={status.target.split("#")[1]}
              />
            </label>
            <button className="btn primary" disabled={busy || wait}>
              Look up
            </button>
          </form>
        )}
        {status && (
          <div className="flex flex-wrap gap-2">
            {status.saved && id !== "github" && (
              <button
                className="btn primary"
                disabled={busy || wait}
                onClick={() => run({ action: "read" })}
              >
                <RefreshCw />
                Read again
              </button>
            )}
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (confirm("Remove the local connection? " + info.revoke))
                  void run({ action: "disconnect" });
              }}
            >
              <Unplug />
              {status.saved ? "Disconnect" : "Clear check"}
            </button>
          </div>
        )}
        <small>{info.revoke}</small>
        {busy && <p role="status">Updating connection…</p>}
        {error && <p role="alert">{error}</p>}
        {current && current.connection.state !== "Connected" && (
          <p role="alert">
            {current.connection.state}. Check the resource, permissions and
            credential before retrying.
          </p>
        )}
        {current && current.connection.state === "Connected" && (
          <div
            className="grid max-h-96 gap-3 overflow-y-auto"
            aria-live="polite"
          >
            {!current.evidence.length && (
              <p>Access verified. No readable text in this selection.</p>
            )}
            {current.evidence.map((entry, i) => (
              <article
                key={i}
                className="rounded-xl bg-[var(--raised)] p-3 [overflow-wrap:anywhere]"
              >
                <strong>{entry.title}</strong>
                <p className="whitespace-pre-wrap">{entry.text}</p>
                {entry.source && (
                  <a
                    href={entry.source}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View source <ExternalLink className="inline" size={13} />
                  </a>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

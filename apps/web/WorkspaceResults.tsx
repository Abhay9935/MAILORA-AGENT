import { useData } from "./shared";
import type { EngineSnapshot } from "../api/enginePolicy";

export function WorkspaceResults({
  query,
  close,
}: {
  query: string;
  close: () => void;
}) {
  const engine = useData<EngineSnapshot>("/engine");
  const mail =
    useData<{ subject: string; from: string; id: string }[]>(
      "/google/messages",
    );
  const term = query.trim().toLowerCase();
  const tasks = engine.data?.items
    .filter(
      (i) =>
        i.kind === "task" &&
        (i.title + " " + i.detail).toLowerCase().includes(term),
    )
    .slice(0, 5);
  const messages = mail.data
    ?.filter((m) => (m.subject + " " + m.from).toLowerCase().includes(term))
    .slice(0, 5);
  return (
    <div className="workspace-results">
      <small>Tasks and recent mail</small>
      {tasks?.map((t) => (
        <a
          key={t.id}
          href={"#Tasks?item=" + encodeURIComponent(t.id)}
          onClick={close}
        >
          Task · {t.title} ({t.state})
        </a>
      ))}
      {messages?.map((m) => (
        <a
          key={m.id}
          href={"#Smart%20Inbox?message=" + encodeURIComponent(m.id)}
          onClick={close}
        >
          Mail · {m.subject || m.from}
        </a>
      ))}
      {engine.error || mail.error ? (
        <p>Some results are unavailable.</p>
      ) : engine.isPending || mail.isPending ? (
        <p>Searching…</p>
      ) : (
        !tasks?.length && !messages?.length && <p>No matching tasks or mail.</p>
      )}
    </div>
  );
}

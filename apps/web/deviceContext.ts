import { retrieve, type Message } from "../api/aiPolicy";
import type { Evidence } from "../inboxAnswers";
import { api, client } from "./shared";

type Context = { evidence: Evidence[]; paused: boolean };
const key = ["/google/messages"];

function recentInbox() {
  const state = client.getQueryState<Message[]>(key);
  if (
    !state ||
    state.status !== "success" ||
    state.isInvalidated ||
    state.fetchStatus !== "idle"
  )
    return;
  const age = Date.now() - state.dataUpdatedAt;
  if (age >= 0 && age < 60000) return state.data;
}

export async function deviceContext(
  question: string,
  gmailQuery: string,
): Promise<Context> {
  const text = question.trim();
  const inbox = recentInbox();
  if (!gmailQuery && text && text.length <= 1200 && inbox?.length) {
    // Recheck authorization and pause before using the in-memory inbox.
    const { ids, paused } = await api<{ ids: string[]; paused: boolean }>(
      "/ai/context-index",
    );
    if (inbox === recentInbox()) {
      const byId = new Map(inbox.map((m) => [m.id, m]));
      const messages = ids.map((id) => byId.get(id));
      if (messages.every((m): m is Message => !!m))
        return { evidence: retrieve(text, messages), paused };
    }
  }
  return api<Context>("/ai/context", {
    question,
    gmailQuery: gmailQuery || undefined,
  });
}

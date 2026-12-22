import { remember } from "./deviceStorage";
import { clientProtocol } from "../protocol";
import { QueryClient, useQuery } from "@tanstack/react-query";
export const client = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchInterval: (q) => {
        const path = q.queryKey[0];
        if (path === "/snooze") {
          const due = Math.min(
            ...Object.values((q.state.data ?? {}) as Record<string, number>),
          );
          return Math.min(900000, Math.max(1000, due - Date.now() + 500));
        }
        // Changes are signalled by the authenticated session heartbeat. This
        // fallback also catches edits that leave the newest timestamp intact.
        return [
          "/settings",
          "/engine",
          "/google/status",
          "/google/messages",
          "/google/labels",
        ].includes(String(path))
          ? 900000
          : 300000;
      },
    },
  },
});
export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(
    "/api" + path,
    body === undefined
      ? { headers: { "X-MailOS-Protocol": clientProtocol } }
      : {
          method: "POST",
          headers: {
            "X-MailOS-Protocol": clientProtocol,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        },
  );
  if (response.status === 401 && path != "/login")
    client.setQueryData(["/session"], { authenticated: false });
  const result: any = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed");
  return result;
}
export function useData<T = any>(path: string, enabled = true) {
  return useQuery({ enabled, queryKey: [path], queryFn: () => api<T>(path) });
}
export function refresh() {
  remember("mailos.changed", crypto.randomUUID());
  return client.invalidateQueries();
}

export function refreshLabels() {
  remember("mailos.changed", crypto.randomUUID());
  return client.invalidateQueries({
    predicate: (q) =>
      [
        "/google/messages",
        "/google/cache",
        "/google/cached",
        "/google/thread",
      ].includes(String(q.queryKey[0])),
  });
}
